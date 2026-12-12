/*
 * A character's own pictures: its portrait, shown on its sheet and as its
 * token on every map. They belong to the character, not to a campaign, so
 * they go with it from campaign to campaign. Stored once per character (by
 * hash); the character's stream names the one in use ('p<n>').
 */

ALTER TABLE gw.character ADD COLUMN next_asset_id INT NOT NULL DEFAULT 1;

CREATE TABLE gw.character_asset (
  character_id BIGINT REFERENCES gw.character ON DELETE CASCADE,
  asset_id INT,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (character_id, asset_id),
  UNIQUE (character_id, sha256)
);

/* Stores a picture for a character, or finds the same one already stored. */
CREATE OR REPLACE FUNCTION gw.character_asset_put(
  _character_id BIGINT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT,
  asset_id OUT INT) AS
$$
BEGIN
  SELECT a.asset_id INTO character_asset_put.asset_id
  FROM gw.character_asset a
  WHERE a.character_id = _character_id AND a.sha256 = _sha256;
  IF FOUND THEN
    RETURN;
  END IF;

  UPDATE gw.character c SET
    next_asset_id = c.next_asset_id + 1
  WHERE c.character_id = _character_id
  RETURNING c.next_asset_id - 1 INTO character_asset_put.asset_id;

  INSERT INTO gw.character_asset (character_id, asset_id, mime, bytes, sha256)
  VALUES (_character_id, character_asset_put.asset_id, _mime, _bytes, _sha256);
END;
$$ LANGUAGE PLPGSQL;

/*
 * Who may see a character's pictures, and who may add one: its owner, and
 * (seeing) everyone in a campaign it has joined or asked to join, (adding)
 * that campaign's GM. NULL when the account may do neither.
 */
CREATE OR REPLACE FUNCTION gw.character_picture_role(
  _character_id BIGINT,
  _account_id BIGINT) RETURNS TEXT AS
$$
  SELECT CASE
    WHEN c.account_id = _account_id THEN 'owner'
    ELSE (
      SELECT min(m.role) /* gm before player */
      FROM gw.campaign_character cc
      JOIN gw.campaign_member m ON m.campaign_id = cc.campaign_id
      WHERE cc.character_id = c.character_id
        AND cc.status IN ('pending', 'approved')
        AND m.account_id = _account_id)
  END
  FROM gw.character c
  WHERE c.character_id = _character_id;
$$ LANGUAGE SQL STABLE;
