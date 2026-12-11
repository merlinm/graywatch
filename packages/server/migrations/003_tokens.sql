/*
 * Token art and the GM's token library.
 *
 * Pictures are kept in the database for now (one backup holds everything),
 * re-encoded by the server to a token-sized WebP before they arrive here.
 * They belong either to a GM's account (library art) or to a campaign (art
 * used on its maps): a campaign's images go with the campaign. Placing a
 * library entry copies its picture into the campaign, so a campaign never
 * depends on what its GM later does to the library. Identical images are
 * stored once per owner.
 */

ALTER TABLE gw.account
  ADD COLUMN next_asset_id INT NOT NULL DEFAULT 1,
  ADD COLUMN next_token_id INT NOT NULL DEFAULT 1;
ALTER TABLE gw.campaign ADD COLUMN next_asset_id INT NOT NULL DEFAULT 1;

CREATE TABLE gw.asset (
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  asset_id INT,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, asset_id),
  UNIQUE (account_id, sha256)
);

CREATE TABLE gw.campaign_asset (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  asset_id INT,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, asset_id),
  UNIQUE (campaign_id, sha256)
);

/*
 * A GM's own token: a whole stat block (the engine's MonsterInit, without
 * id or vitals), usually copied from an SRD monster and changed, with an
 * optional picture. Private to the GM; usable in any campaign they run.
 */
CREATE TABLE gw.library_token (
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  token_id INT,
  name TEXT NOT NULL,
  stats JSONB NOT NULL,
  art_asset_id INT,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, token_id),
  FOREIGN KEY (account_id, art_asset_id) REFERENCES gw.asset,
  CONSTRAINT library_token_name CHECK (length(name) BETWEEN 1 AND 120)
);

/* Stores a library image, or finds the same one already stored. */
CREATE OR REPLACE FUNCTION gw.asset_put(
  _account_id BIGINT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT,
  asset_id OUT INT) AS
$$
BEGIN
  SELECT a.asset_id INTO asset_put.asset_id
  FROM gw.asset a
  WHERE a.account_id = _account_id AND a.sha256 = _sha256;
  IF FOUND THEN
    RETURN;
  END IF;

  UPDATE gw.account a SET
    next_asset_id = a.next_asset_id + 1
  WHERE a.account_id = _account_id
  RETURNING a.next_asset_id - 1 INTO asset_put.asset_id;

  INSERT INTO gw.asset (account_id, asset_id, mime, bytes, sha256)
  VALUES (_account_id, asset_put.asset_id, _mime, _bytes, _sha256);
END;
$$ LANGUAGE PLPGSQL;

/* Stores a campaign image, or finds the same one already stored. */
CREATE OR REPLACE FUNCTION gw.campaign_asset_put(
  _campaign_id BIGINT,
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

  INSERT INTO gw.campaign_asset (campaign_id, asset_id, mime, bytes, sha256)
  VALUES (_campaign_id, campaign_asset_put.asset_id, _mime, _bytes, _sha256);
END;
$$ LANGUAGE PLPGSQL;

/* Copies one of the GM's library images into a campaign; NULL if no such image. */
CREATE OR REPLACE FUNCTION gw.campaign_asset_import(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _asset_id INT,
  asset_id OUT INT) AS
$$
  SELECT gw.campaign_asset_put(_campaign_id, a.mime, a.bytes, a.sha256)
  FROM gw.asset a
  WHERE a.account_id = _account_id AND a.asset_id = _asset_id;
$$ LANGUAGE SQL;

/* Adds a token to the GM's library (_token_id NULL) or replaces one. Returns NULL for an unknown token. */
CREATE OR REPLACE FUNCTION gw.library_token_save(
  _account_id BIGINT,
  _token_id INT,
  _name TEXT,
  _stats JSONB,
  _art_asset_id INT,
  token_id OUT INT) AS
$$
BEGIN
  IF _token_id IS NULL THEN
    UPDATE gw.account a SET
      next_token_id = a.next_token_id + 1
    WHERE a.account_id = _account_id
    RETURNING a.next_token_id - 1 INTO library_token_save.token_id;

    INSERT INTO gw.library_token (account_id, token_id, name, stats, art_asset_id)
    VALUES (_account_id, library_token_save.token_id, _name, _stats, _art_asset_id);
    RETURN;
  END IF;

  UPDATE gw.library_token t SET
    name = _name,
    stats = _stats,
    art_asset_id = _art_asset_id,
    updated = now()
  WHERE t.account_id = _account_id AND t.token_id = _token_id
  RETURNING t.token_id INTO library_token_save.token_id;
END;
$$ LANGUAGE PLPGSQL;

CREATE OR REPLACE FUNCTION gw.library_token_delete(
  _account_id BIGINT,
  _token_id INT) RETURNS BOOLEAN AS
$$
  WITH d AS (
    DELETE FROM gw.library_token t
    WHERE t.account_id = _account_id AND t.token_id = _token_id
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM d);
$$ LANGUAGE SQL;

/* Copies a campaign image into the GM's library ("save to library" from the map); NULL if no such image. */
CREATE OR REPLACE FUNCTION gw.asset_import(
  _account_id BIGINT,
  _campaign_id BIGINT,
  _asset_id INT,
  asset_id OUT INT) AS
$$
  SELECT gw.asset_put(_account_id, a.mime, a.bytes, a.sha256)
  FROM gw.campaign_asset a
  WHERE a.campaign_id = _campaign_id AND a.asset_id = _asset_id;
$$ LANGUAGE SQL;
