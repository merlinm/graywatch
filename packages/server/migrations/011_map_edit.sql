/*
 * The GM edits a scene's map. The edit becomes the map's next version (the
 * scene moves onto it; past versions stay as they were for the scenes and
 * events that name them), and the map in the GM's library takes the new
 * terrain, for the scenes opened from it later.
 */
CREATE OR REPLACE FUNCTION gw.map_edit(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT,
  _map_id INT,
  _version INT,
  _terrain TEXT) RETURNS VOID AS
$$
DECLARE
  _m gw.map;
BEGIN
  UPDATE gw.map m SET
    terrain = _terrain,
    next_version = m.next_version + 1,
    updated = now()
  WHERE m.account_id = _account_id AND m.map_id = _map_id AND m.next_version = _version
  RETURNING * INTO _m;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'the map changed meanwhile' USING ERRCODE = 'serialization_failure';
  END IF;

  INSERT INTO gw.map_version (
    account_id,
    map_id,
    version,
    width,
    height,
    terrain)
  VALUES (
    _account_id,
    _map_id,
    _version,
    _m.width,
    _m.height,
    _terrain);

  UPDATE gw.scene s SET
    map_version = _version
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id;
END;
$$ LANGUAGE PLPGSQL;
