/*
 * A map's picture in one round trip, with its door (who may see it) in the
 * same call. A picture the asker already holds (its sha256 in _known: the
 * browser's copy, or a thumbnail the server keeps) comes back without its
 * bytes, so a check that nothing changed carries no picture across.
 */

/*
 * _campaign_id given: the picture of a map a scene of that campaign is on
 * (the caller has checked membership). Otherwise: the viewer's own map, or
 * one shared with them, still in their library and with a picture of its own.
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
      AND m.library_id IS NULL AND m.removed IS NULL AND m.background_asset = 'own'
      AND (m.shared OR m.account_id = _viewer)) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT p.mime, p.sha256, CASE WHEN p.sha256 = ANY (_known) THEN NULL ELSE p.bytes END
    FROM gw.map_picture p
    WHERE p.account_id = _owner AND p.map_id = _map_id;
END;
$$ LANGUAGE PLPGSQL STABLE;
