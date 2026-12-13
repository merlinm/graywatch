/*
 * Maps in the library: each GM's own, edited on the map page by their
 * owner alone. A map holds what a new scene starts from: its terrain (doors
 * shut or open as drawn), heights, light, placed lights and picture. A scene
 * opened from it takes a copy and changes it freely in play; the owner's
 * later edits reach the scenes opened after them, not those already open.
 * A shared map can be opened by any GM, a private one by its owner only.
 *
 * The in-scene map editor of 011 is gone: a scene's map stays the version
 * it opened with.
 */

DROP FUNCTION gw.map_edit(BIGINT, INT, BIGINT, INT, INT, TEXT);

ALTER TABLE gw.map
  ADD COLUMN shared BOOLEAN NOT NULL DEFAULT false,
  /* {"heights": a code per foot as a scene keeps them (SceneState.heights) or null, "light": "bright"|"dim"|"dark", "lights": [{pos, name, brightFt, dimFt, lit}]} */
  ADD COLUMN details JSONB NOT NULL DEFAULT '{}',
  /* A built-in map a scene was opened from ('crypt-hall'): kept for the scene, never listed or edited. */
  ADD COLUMN library_id TEXT;

COMMENT ON COLUMN gw.map.background_asset IS 'the picture: builtin/<file>, or "own" (in gw.map_picture)';

/* A map's own picture, copied into a campaign's pictures when a scene opens on the map. */
CREATE TABLE gw.map_picture (
  account_id BIGINT,
  map_id INT,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, map_id),
  FOREIGN KEY (account_id, map_id) REFERENCES gw.map ON DELETE CASCADE
);

/* Sets a map's own picture, replacing any it had. */
CREATE OR REPLACE FUNCTION gw.map_picture_put(
  _account_id BIGINT,
  _map_id INT,
  _mime TEXT,
  _bytes BYTEA,
  _sha256 TEXT) RETURNS VOID AS
$$
  INSERT INTO gw.map_picture (account_id, map_id, mime, bytes, sha256)
  VALUES (_account_id, _map_id, _mime, _bytes, _sha256)
  ON CONFLICT (account_id, map_id) DO UPDATE SET
    mime = EXCLUDED.mime,
    bytes = EXCLUDED.bytes,
    sha256 = EXCLUDED.sha256,
    created = now();
$$ LANGUAGE SQL;

/* The owner saves a map: its terrain (same size), name, details, picture and whether it is shared. */
CREATE OR REPLACE FUNCTION gw.map_save(
  _account_id BIGINT,
  _map_id INT,
  _name TEXT,
  _terrain TEXT,
  _details JSONB,
  _picture TEXT,
  _shared BOOLEAN) RETURNS BOOLEAN AS
$$
BEGIN
  UPDATE gw.map m SET
    name = _name,
    terrain = _terrain,
    details = _details,
    background_asset = _picture,
    shared = _shared,
    updated = now()
  WHERE m.account_id = _account_id AND m.map_id = _map_id AND m.library_id IS NULL;
  RETURN FOUND;
END;
$$ LANGUAGE PLPGSQL;

/*
 * A new scene of a campaign on a map in the library (the GM's own, or one
 * shared by another GM): the map's terrain as it stands becomes its next
 * version, which the scene keeps.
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
  UPDATE gw.map m SET
    next_version = m.next_version + 1
  WHERE m.account_id = _map_account_id AND m.map_id = _map_id
  RETURNING * INTO _m;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such map' USING ERRCODE = 'no_data_found';
  END IF;

  map_version := _m.next_version - 1;
  width := _m.width;
  height := _m.height;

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

/*
 * Maps already made: their picture, heights, light and lights as their
 * newest scene has them, so the map page shows what the GM has been playing.
 */
DO $$
DECLARE
  _r RECORD;
  _picture TEXT;
BEGIN
  FOR _r IN
    SELECT DISTINCT ON (s.map_account_id, s.map_id)
      s.map_account_id,
      s.map_id,
      s.campaign_id,
      s.state,
      m.width,
      m.height
    FROM gw.scene s
    JOIN gw.map m ON m.account_id = s.map_account_id AND m.map_id = s.map_id
    WHERE s.state IS NOT NULL
    ORDER BY s.map_account_id, s.map_id, s.created DESC
  LOOP
    _picture := _r.state ->> 'background';
    IF _picture ~ '^c\d+$' THEN
      PERFORM gw.map_picture_put(_r.map_account_id, _r.map_id, a.mime, a.bytes, a.sha256)
      FROM gw.campaign_asset a
      WHERE a.campaign_id = _r.campaign_id AND a.asset_id = substr(_picture, 2)::INT;
      _picture := CASE WHEN FOUND THEN 'own' END;
    ELSIF _picture IS NOT NULL AND _picture !~ '^builtin/' THEN
      _picture := NULL;
    END IF;

    UPDATE gw.map m SET
      background_asset = _picture,
      details = jsonb_build_object(
        'heights', CASE WHEN length(_r.state ->> 'heights') = _r.width * _r.height THEN _r.state ->> 'heights' END,
        'light', coalesce(_r.state ->> 'light', 'bright'),
        'lights', coalesce((
          SELECT jsonb_agg(o - 'id' - 'kind')
          FROM jsonb_array_elements(coalesce(_r.state -> 'objects', '[]')) o
          WHERE o ->> 'kind' = 'light'), '[]'))
    WHERE m.account_id = _r.map_account_id AND m.map_id = _r.map_id;
  END LOOP;
END;
$$;

/* What a new scene opened with, kept on the map it made in its GM's library (a built-in map marked by its id). */
CREATE OR REPLACE FUNCTION gw.map_remember(
  _account_id BIGINT,
  _map_id INT,
  _picture TEXT,
  _details JSONB,
  _library_id TEXT) RETURNS VOID AS
$$
  UPDATE gw.map m SET
    background_asset = _picture,
    details = _details,
    library_id = _library_id
  WHERE m.account_id = _account_id AND m.map_id = _map_id;
$$ LANGUAGE SQL;
