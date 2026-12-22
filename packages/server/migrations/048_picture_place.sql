/*
 * How each of an account's library pictures is first placed on a map:
 * its size in feet, its look, its layer, and whether it is scenery
 * ({w, h, look, layer, scenery}, each missing: worked out as before).
 * The GM sets them when adding the picture, or from one placed.
 */
ALTER TABLE gw.account_image ADD COLUMN place JSONB NOT NULL DEFAULT '{}';
ALTER TABLE gw.account_image ADD CONSTRAINT account_image_place CHECK (jsonb_typeof(place) = 'object');

DROP FUNCTION gw.account_image_put(BIGINT, TEXT, BYTEA, TEXT, BOOLEAN, INT, TEXT, TEXT);

/*
 * Stores a picture for an account, or finds the same one already stored.
 * Listed (_list): it shows in the account's library, at most _max of them
 * (none: no limit); a stored one taken out before comes back, with the
 * name, category and placing given.
 */
CREATE FUNCTION gw.account_image_put(
  _account_id BIGINT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT,
  _list BOOLEAN,
  _max INT,
  _name TEXT,
  _category TEXT,
  _place JSONB DEFAULT '{}',
  image_id OUT INT) AS
$$
DECLARE
  _listed BOOLEAN;
  _found BOOLEAN;
BEGIN
  SELECT i.image_id, i.listed INTO account_image_put.image_id, _listed
  FROM gw.account_image i
  WHERE i.account_id = _account_id AND i.sha256 = _sha256;
  _found := FOUND;
  IF _found AND (_listed OR NOT _list) THEN
    RETURN;
  END IF;

  IF _list AND _max IS NOT NULL AND (
    SELECT count(*) FROM gw.account_image i WHERE i.account_id = _account_id AND i.listed
  ) >= _max THEN
    RAISE EXCEPTION 'at most % pictures in your library: remove some first', _max USING ERRCODE = 'program_limit_exceeded';
  END IF;

  IF _found THEN
    UPDATE gw.account_image i SET
      listed = true,
      name = _name,
      category = _category,
      place = _place
    WHERE i.account_id = _account_id AND i.image_id = account_image_put.image_id;
    RETURN;
  END IF;

  UPDATE gw.account a SET
    next_image_id = a.next_image_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_image_id - 1 INTO account_image_put.image_id;

  INSERT INTO gw.account_image (account_id, image_id, mime, bytes, sha256, listed, name, category, place)
  VALUES (_account_id, account_image_put.image_id, _mime, _bytes, _sha256, _list, _name, _category, _place);
END;
$$ LANGUAGE PLPGSQL;
