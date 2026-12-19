/*
 * Copies of built-in maps, made as a campaign opens a scene on one, are the
 * campaign's own and never listed in the map library. The demo and the
 * starter table opened theirs without marking them built-in, so each demo
 * started (and each reset) put another "The broken lookout" in everyone's
 * map browser; this marks those already made.
 *
 * A copy lives only as long as a scene is on it: deleting a campaign or a
 * scene now deletes the copies it leaves unused, so the demo, made afresh
 * on each reset, recycles its map instead of leaking one each time.
 *
 * drops data: copies of built-in maps that no scene is on (unlisted, and
 * unreachable once their campaign was deleted), with their versions,
 * setups and pictures.
 */

UPDATE gw.map m
SET library_id = b.library_id
FROM (VALUES
  ('The broken lookout', 'broken-lookout'),
  ('The crypt hall', 'crypt-hall'),
  ('The flooded ossuary', 'flooded-ossuary'),
  ('Millbrook village', 'millbrook-village')) AS b (name, library_id)
WHERE m.library_id IS NULL
  AND m.name = b.name
  AND m.details = '{}'::jsonb;

/* Deletes a built-in map's copy that no scene is on; false if it is not such a copy, or a scene is on it. */
CREATE OR REPLACE FUNCTION gw.map_copy_drop(
  _account_id BIGINT,
  _map_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  PERFORM 1 FROM gw.map m
  WHERE m.account_id = _account_id AND m.map_id = _map_id AND m.library_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM 1 FROM gw.scene s
  WHERE s.map_account_id = _account_id AND s.map_id = _map_id;
  IF FOUND THEN
    RETURN false;
  END IF;

  DELETE FROM gw.scene_setup ss WHERE ss.account_id = _account_id AND ss.map_id = _map_id;
  DELETE FROM gw.map_version v WHERE v.account_id = _account_id AND v.map_id = _map_id;
  DELETE FROM gw.map m WHERE m.account_id = _account_id AND m.map_id = _map_id;
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/*
 * The campaign's maker deletes it; false if it is not theirs. Characters
 * must have left it first (no pending or approved attachment remains).
 * Copies of built-in maps its scenes leave unused go with it.
 */
CREATE OR REPLACE FUNCTION gw.campaign_delete(
  _account_id BIGINT,
  _campaign_id BIGINT) RETURNS BOOLEAN AS
$$
DECLARE
  _owners BIGINT[];
  _ids INT[];
BEGIN
  PERFORM 1 FROM gw.campaign c
  WHERE c.campaign_id = _campaign_id AND c.account_id = _account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM 1 FROM gw.campaign_character cc
  WHERE cc.campaign_id = _campaign_id AND cc.status IN ('pending', 'approved');
  IF FOUND THEN
    RAISE EXCEPTION 'campaign % still has characters in it', _campaign_id;
  END IF;

  SELECT array_agg(x.map_account_id), array_agg(x.map_id) INTO _owners, _ids
  FROM (
    SELECT DISTINCT s.map_account_id, s.map_id
    FROM gw.scene s
    WHERE s.campaign_id = _campaign_id AND s.map_account_id IS NOT NULL) x;

  UPDATE gw.campaign c SET current_scene_id = NULL WHERE c.campaign_id = _campaign_id;
  DELETE FROM gw.scene_event e WHERE e.campaign_id = _campaign_id;
  DELETE FROM gw.scene s WHERE s.campaign_id = _campaign_id;
  DELETE FROM gw.campaign c WHERE c.campaign_id = _campaign_id;

  FOR i IN 1 .. coalesce(array_length(_ids, 1), 0) LOOP
    PERFORM gw.map_copy_drop(_owners[i], _ids[i]);
  END LOOP;
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/* A scene goes (no character on it); a copy of a built-in map it leaves unused goes with it. */
CREATE OR REPLACE FUNCTION gw.scene_delete(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS BOOLEAN AS
$$
DECLARE
  _map_account_id BIGINT;
  _map_id INT;
BEGIN
  SELECT s.map_account_id, s.map_id INTO _map_account_id, _map_id
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM 1 FROM gw.scene_token t
  WHERE t.campaign_id = _campaign_id AND t.scene_id = _scene_id AND t.kind = 'character';
  IF FOUND THEN
    RAISE EXCEPTION 'scene %.% still has characters on it', _campaign_id, _scene_id;
  END IF;

  UPDATE gw.campaign c SET current_scene_id = NULL
  WHERE c.campaign_id = _campaign_id AND c.current_scene_id = _scene_id;
  DELETE FROM gw.scene_event e WHERE e.campaign_id = _campaign_id AND e.scene_id = _scene_id;
  DELETE FROM gw.scene s WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id;
  IF _map_account_id IS NOT NULL THEN
    PERFORM gw.map_copy_drop(_map_account_id, _map_id);
  END IF;
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/* The copies already left behind. */
SELECT gw.map_copy_drop(m.account_id, m.map_id)
FROM gw.map m
WHERE m.library_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM gw.scene s WHERE s.map_account_id = m.account_id AND s.map_id = m.map_id);
