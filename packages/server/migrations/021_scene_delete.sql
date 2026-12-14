/*
 * Deleting a map from a campaign, for good: the scene, its events and its
 * tokens. The server first takes every character off it (an event on each
 * character's own stream), so no character is left standing on a map that
 * is gone. The intents that made its events stay, as a record of what each
 * account asked for; the library map it was opened on is not touched.
 */
CREATE OR REPLACE FUNCTION gw.scene_delete(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  PERFORM 1 FROM gw.scene s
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
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;
