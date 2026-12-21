/*
 * Each account's own pictures as a library: a name and a category for
 * each, and a limit on how many it lists. A picture taken out of the
 * library while one of the account's maps still shows it stays stored for
 * that map, unlisted; otherwise it is deleted. Copies kept for a map
 * remembered from a scene are stored unlisted.
 */

ALTER TABLE gw.account_image ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE gw.account_image ADD COLUMN category TEXT NOT NULL DEFAULT 'other';
ALTER TABLE gw.account_image ADD COLUMN listed BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE gw.account_image ADD CONSTRAINT account_image_category
  CHECK (category IN ('furniture', 'containers', 'nature', 'structures', 'vehicles', 'dungeon', 'effects', 'other'));
ALTER TABLE gw.account_image ADD CONSTRAINT account_image_name CHECK (length(name) <= 60);

DROP FUNCTION gw.account_image_put(BIGINT, TEXT, BYTEA, TEXT);

/*
 * Stores a picture for an account, or finds the same one already stored.
 * Listed (_list): it shows in the account's library, at most _max of them
 * (none: no limit); a stored one taken out before comes back, with the
 * name and category given.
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
      category = _category
    WHERE i.account_id = _account_id AND i.image_id = account_image_put.image_id;
    RETURN;
  END IF;

  UPDATE gw.account a SET
    next_image_id = a.next_image_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_image_id - 1 INTO account_image_put.image_id;

  INSERT INTO gw.account_image (account_id, image_id, mime, bytes, sha256, listed, name, category)
  VALUES (_account_id, account_image_put.image_id, _mime, _bytes, _sha256, _list, _name, _category);
END;
$$ LANGUAGE PLPGSQL;

/* Copies a campaign's pictures into an account's own, unlisted unless already listed: the account picture each became. */
CREATE OR REPLACE FUNCTION gw.campaign_images_to_account(
  _account_id BIGINT,
  _campaign_id BIGINT,
  _asset_ids INT[]) RETURNS TABLE (asset_id INT, image_id INT) AS
$$
  SELECT a.asset_id, gw.account_image_put(_account_id, a.mime, a.bytes, a.sha256, false, NULL, '', 'other')
  FROM gw.campaign_asset a
  WHERE a.campaign_id = _campaign_id AND a.asset_id = ANY (_asset_ids);
$$ LANGUAGE SQL;

/*
 * Takes a picture out of an account's library: 'kept' if one of the
 * account's maps still shows it (it stays stored, unlisted), 'deleted'
 * otherwise; no row if there is no such listed picture.
 */
CREATE FUNCTION gw.account_image_remove(
  _account_id BIGINT,
  _image_id INT) RETURNS TABLE (outcome TEXT) AS
$$
  WITH used AS (
    SELECT EXISTS (
      SELECT 1
      FROM gw.map m
      WHERE m.account_id = _account_id
        AND m.details->'images' @> jsonb_build_array(jsonb_build_object('art', 'a' || _account_id || '.' || _image_id))
    ) AS yes
  ),
  unlisted AS (
    UPDATE gw.account_image i SET
      listed = false
    FROM used
    WHERE i.account_id = _account_id AND i.image_id = _image_id AND i.listed AND used.yes
    RETURNING 'kept'::TEXT AS outcome
  ),
  deleted AS (
    /* drops data: a library picture no map of the account shows */
    DELETE FROM gw.account_image i
    USING used
    WHERE i.account_id = _account_id AND i.image_id = _image_id AND i.listed AND NOT used.yes
    RETURNING 'deleted'::TEXT AS outcome
  )
  SELECT outcome FROM unlisted
  UNION ALL
  SELECT outcome FROM deleted;
$$ LANGUAGE SQL;
