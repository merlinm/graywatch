/*
 * Every map in the library is everyone's to see and open scenes on; only
 * its owner changes it. Maps once kept private are now shared like the rest.
 */

ALTER TABLE gw.map ALTER COLUMN shared SET DEFAULT true;
UPDATE gw.map SET shared = true WHERE NOT shared AND removed IS NULL;

/*
 * _campaign_id given: the picture of a map a scene of that campaign is on
 * (the caller has checked membership). Otherwise: any map still in the
 * library with a picture of its own.
 */
CREATE OR REPLACE FUNCTION gw.map_picture_read(
  _viewer BIGINT,
  _campaign_id BIGINT,
  _owner BIGINT,
  _map_id INT,
  _known TEXT[]) RETURNS TABLE (mime TEXT, sha256 TEXT, bytes BYTEA) AS
$$
#variable_conflict use_column
BEGIN
  IF _campaign_id IS NOT NULL THEN
    IF NOT gw.campaign_uses_map(_campaign_id, _owner, _map_id) THEN
      RETURN;
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM gw.map m
    WHERE m.account_id = _owner AND m.map_id = _map_id
      AND m.library_id IS NULL AND m.removed IS NULL AND m.background_asset = 'own') THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT p.mime, p.sha256, CASE WHEN p.sha256 = ANY (_known) THEN NULL ELSE p.bytes END
    FROM gw.map_picture p
    WHERE p.account_id = _owner AND p.map_id = _map_id;
END;
$$ LANGUAGE PLPGSQL STABLE;
