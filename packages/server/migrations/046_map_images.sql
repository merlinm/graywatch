/*
 * Pictures placed on maps (a rug, a cart, a roof).
 *
 * In a scene they are campaign pictures of kind 'stamp' (c<n>), uploaded
 * by the GM, which players see like any of the campaign's pictures. A map
 * in the library keeps its own in its owner's account (a<account>.<n>):
 * the library is open to everyone, and so are these. A scene opened on a
 * library map takes copies into its campaign; a scene opened on new
 * material gives its library map copies of its own. Identical pictures
 * are stored once per owner.
 */

ALTER TABLE gw.campaign_asset DROP CONSTRAINT campaign_asset_kind;
ALTER TABLE gw.campaign_asset ADD CONSTRAINT campaign_asset_kind CHECK (kind IN ('token', 'map', 'lore', 'stamp'));

ALTER TABLE gw.account ADD COLUMN next_image_id INT NOT NULL DEFAULT 1;

CREATE TABLE gw.account_image (
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  image_id INT,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, image_id),
  UNIQUE (account_id, sha256)
);

/* Stores a picture for an account's maps, or finds the same one already stored. */
CREATE OR REPLACE FUNCTION gw.account_image_put(
  _account_id BIGINT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT,
  image_id OUT INT) AS
$$
BEGIN
  SELECT i.image_id INTO account_image_put.image_id
  FROM gw.account_image i
  WHERE i.account_id = _account_id AND i.sha256 = _sha256;
  IF FOUND THEN
    RETURN;
  END IF;

  UPDATE gw.account a SET
    next_image_id = a.next_image_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_image_id - 1 INTO account_image_put.image_id;

  INSERT INTO gw.account_image (account_id, image_id, mime, bytes, sha256)
  VALUES (_account_id, account_image_put.image_id, _mime, _bytes, _sha256);
END;
$$ LANGUAGE PLPGSQL;

/* Copies an account's map pictures into a campaign: the campaign picture each became. Those not found are left out. */
CREATE OR REPLACE FUNCTION gw.account_images_to_campaign(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _image_ids INT[]) RETURNS TABLE (image_id INT, asset_id INT) AS
$$
  SELECT i.image_id, gw.campaign_asset_put(_campaign_id, 'stamp', i.mime, i.bytes, i.sha256)
  FROM gw.account_image i
  WHERE i.account_id = _account_id AND i.image_id = ANY (_image_ids);
$$ LANGUAGE SQL;

/* Copies a campaign's pictures into an account's map pictures: the account picture each became. Those not found are left out. */
CREATE OR REPLACE FUNCTION gw.campaign_images_to_account(
  _account_id BIGINT,
  _campaign_id BIGINT,
  _asset_ids INT[]) RETURNS TABLE (asset_id INT, image_id INT) AS
$$
  SELECT a.asset_id, gw.account_image_put(_account_id, a.mime, a.bytes, a.sha256)
  FROM gw.campaign_asset a
  WHERE a.campaign_id = _campaign_id AND a.asset_id = ANY (_asset_ids);
$$ LANGUAGE SQL;
