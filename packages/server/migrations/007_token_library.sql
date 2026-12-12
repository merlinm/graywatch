/*
 * The token library page. The library itself stays in the code (004); a
 * campaign adds two things to it:
 *
 *   - what each of its pictures is for ('token' or 'map'), so the page can
 *     show the token pictures apart from the maps;
 *   - its own picture for a library monster (by the monster's content id),
 *     used in place of the built-in one when the GM places that monster.
 */

ALTER TABLE gw.campaign_asset ADD COLUMN kind TEXT NOT NULL DEFAULT 'token' CHECK (kind IN ('token', 'map'));

/* Pictures already under a map are maps. */
UPDATE gw.campaign_asset a SET
  kind = 'map'
FROM gw.scene s
WHERE s.campaign_id = a.campaign_id
  AND s.state ->> 'background' = 'c' || a.asset_id;

DROP FUNCTION gw.campaign_asset_put(BIGINT, TEXT, BYTEA, TEXT);

/* Stores a picture for a campaign, or finds the same one already stored. */
CREATE OR REPLACE FUNCTION gw.campaign_asset_put(
  _campaign_id BIGINT,
  _kind TEXT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT,
  asset_id OUT INT) AS
$$
BEGIN
  SELECT a.asset_id INTO campaign_asset_put.asset_id
  FROM gw.campaign_asset a
  WHERE a.campaign_id = _campaign_id AND a.sha256 = _sha256;
  IF FOUND THEN
    RETURN;
  END IF;

  UPDATE gw.campaign c SET
    next_asset_id = c.next_asset_id + 1
  WHERE c.campaign_id = _campaign_id
  RETURNING c.next_asset_id - 1 INTO campaign_asset_put.asset_id;

  INSERT INTO gw.campaign_asset (campaign_id, asset_id, kind, mime, bytes, sha256)
  VALUES (_campaign_id, campaign_asset_put.asset_id, _kind, _mime, _bytes, _sha256);
END;
$$ LANGUAGE PLPGSQL;

CREATE TABLE gw.campaign_monster_art (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  source_ref TEXT,
  art TEXT NOT NULL,
  PRIMARY KEY (campaign_id, source_ref)
);

/* Sets the campaign's picture for a library monster; NULL goes back to the built-in one. */
CREATE OR REPLACE FUNCTION gw.campaign_monster_art_set(
  _campaign_id BIGINT,
  _source_ref TEXT,
  _art TEXT) RETURNS VOID AS
$$
BEGIN
  IF _art IS NULL THEN
    DELETE FROM gw.campaign_monster_art a
    WHERE a.campaign_id = _campaign_id AND a.source_ref = _source_ref;
    RETURN;
  END IF;

  INSERT INTO gw.campaign_monster_art (campaign_id, source_ref, art)
  VALUES (_campaign_id, _source_ref, _art)
  ON CONFLICT (campaign_id, source_ref) DO UPDATE SET
    art = excluded.art;
END;
$$ LANGUAGE PLPGSQL;
