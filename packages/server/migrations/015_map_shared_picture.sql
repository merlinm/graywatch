/*
 * Scenes share their map's picture and versions instead of copying them.
 *
 * A scene opened on a library map shows the map's own picture (art
 * m<account>.<map>); the owner replacing it changes it in every scene on
 * the map. A new scene reuses the map's newest version when the terrain has
 * not changed since, so a map opened many times is stored once.
 */

CREATE OR REPLACE FUNCTION gw.scene_from_map(
  _campaign_id BIGINT,
  _map_account_id BIGINT,
  _map_id INT,
  _name TEXT,
  _engine_version TEXT,
  scene_id OUT INT,
  map_version OUT INT,
  width OUT INT,
  height OUT INT) AS
$$
DECLARE
  _m gw.map;
BEGIN
  SELECT * INTO _m
  FROM gw.map m
  WHERE m.account_id = _map_account_id AND m.map_id = _map_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such map' USING ERRCODE = 'no_data_found';
  END IF;

  width := _m.width;
  height := _m.height;

  /* The newest version, if it is the map as it stands. */
  SELECT v.version INTO scene_from_map.map_version
  FROM gw.map_version v
  WHERE
    v.account_id = _map_account_id
    AND v.map_id = _map_id
    AND v.version = _m.next_version - 1
    AND v.width = _m.width
    AND v.height = _m.height
    AND v.terrain = _m.terrain;

  IF NOT FOUND THEN
    UPDATE gw.map m SET
      next_version = m.next_version + 1
    WHERE m.account_id = _map_account_id AND m.map_id = _map_id;

    map_version := _m.next_version;

    INSERT INTO gw.map_version (
      account_id,
      map_id,
      version,
      width,
      height,
      terrain)
    VALUES (
      _map_account_id,
      _map_id,
      scene_from_map.map_version,
      _m.width,
      _m.height,
      _m.terrain);
  END IF;

  UPDATE gw.campaign c SET
    next_scene_id = c.next_scene_id + 1
  WHERE c.campaign_id = _campaign_id
  RETURNING c.next_scene_id - 1 INTO scene_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such campaign' USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO gw.scene (
    campaign_id,
    scene_id,
    name,
    map_account_id,
    map_id,
    map_version,
    status,
    engine_version)
  VALUES (
    _campaign_id,
    scene_from_map.scene_id,
    coalesce(_name, _m.name),
    _map_account_id,
    _map_id,
    scene_from_map.map_version,
    'new',
    _engine_version);
END;
$$ LANGUAGE PLPGSQL;

/* Whether a campaign has a scene on a map: its members may then see the map's picture. */
CREATE OR REPLACE FUNCTION gw.campaign_uses_map(
  _campaign_id BIGINT,
  _map_account_id BIGINT,
  _map_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM gw.scene s
    WHERE s.campaign_id = _campaign_id AND s.map_account_id = _map_account_id AND s.map_id = _map_id);
END;
$$ LANGUAGE PLPGSQL;
