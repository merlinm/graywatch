/*
 * A campaign is open to its players, or closed. Closed, players see no map
 * at all; open, they see the one map the GM has open, wherever their own
 * tokens stand. A new campaign starts closed. Those made before this keep
 * playing as they did: open.
 */

ALTER TABLE gw.campaign ADD COLUMN is_open BOOLEAN NOT NULL DEFAULT false;

UPDATE gw.campaign SET
  is_open = true;

/* The map players may see: the current one while open, none while closed. */
CREATE OR REPLACE FUNCTION gw.campaign_players_map(
  _campaign_id BIGINT) RETURNS INT AS
$$
  SELECT CASE WHEN c.is_open THEN gw.campaign_current(c.campaign_id) END
  FROM gw.campaign c
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL STABLE;

/* Tells every open page of the campaign where its players are, and whether it is open. */
CREATE OR REPLACE FUNCTION gw.campaign_notify(
  _campaign_id BIGINT) RETURNS VOID AS
$$
  SELECT pg_notify(
    'graywatch_events',
    jsonb_build_object(
      'op', 'current',
      'campaignId', c.campaign_id,
      'sceneId', gw.campaign_current(c.campaign_id),
      'open', c.is_open)::TEXT)
  FROM gw.campaign c
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL;

/* Moves the players to another map of the campaign. Returns false for a map that is not the campaign's. */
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

  PERFORM gw.campaign_notify(_campaign_id);
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/*
 * Opens the campaign to its players, on the given map (or the current one
 * when none is given), or closes it. Returns false for a map that is not
 * the campaign's.
 */
CREATE OR REPLACE FUNCTION gw.campaign_open_set(
  _campaign_id BIGINT,
  _open BOOLEAN,
  _scene_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  IF _scene_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM gw.scene s
    WHERE s.campaign_id = _campaign_id
      AND s.scene_id = _scene_id)
  THEN
    RETURN false;
  END IF;

  UPDATE gw.campaign SET
    is_open = _open,
    current_scene_id = coalesce(_scene_id, current_scene_id)
  WHERE campaign_id = _campaign_id;

  PERFORM gw.campaign_notify(_campaign_id);
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;
