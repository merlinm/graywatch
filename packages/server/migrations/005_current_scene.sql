/*
 * The campaign's current map: the one the players are on. The GM picks it;
 * players see and enter only that map. With none picked, the campaign's
 * first map is current.
 */

ALTER TABLE gw.campaign ADD COLUMN current_scene_id INT;

ALTER TABLE gw.campaign
  ADD CONSTRAINT campaign_current_scene_fkey
  FOREIGN KEY (campaign_id, current_scene_id)
  REFERENCES gw.scene (campaign_id, scene_id)
  ON DELETE SET NULL (current_scene_id);

/* The map players are on: the one the GM picked, else the first. */
CREATE OR REPLACE FUNCTION gw.campaign_current(
  _campaign_id BIGINT) RETURNS INT AS
$$
  SELECT coalesce(
    c.current_scene_id,
    (
      SELECT min(s.scene_id)
      FROM gw.scene s
      WHERE s.campaign_id = c.campaign_id
    ))
  FROM gw.campaign c
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL STABLE;

/*
 * Moves the players to another map of the campaign, and tells every open
 * page of the campaign (on the events channel) so players' pages follow.
 * Returns false for a map that is not the campaign's.
 */
CREATE OR REPLACE FUNCTION gw.campaign_current_set(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM gw.scene s
    WHERE s.campaign_id = _campaign_id
      AND s.scene_id = _scene_id)
  THEN
    RETURN false;
  END IF;

  UPDATE gw.campaign SET
    current_scene_id = _scene_id
  WHERE campaign_id = _campaign_id;

  PERFORM pg_notify(
    'graywatch_events',
    jsonb_build_object(
      'op', 'current',
      'campaignId', _campaign_id,
      'sceneId', _scene_id)::TEXT);

  RETURN true;
END;
$$ LANGUAGE PLPGSQL;
