/*
 * Deleting maps and campaigns, for good.
 *
 * A map is deleted only while no scene in any campaign is on it: a scene
 * refers to the map's versions. Its versions, prepared setups and picture
 * go with it.
 *
 * A campaign goes whole: its scenes and their events, tokens, members,
 * pictures and adventures. Characters are the players' own and stay; the
 * server lets each go from the campaign (an event on its own stream) before
 * this is called. The intents that made the campaign's events stay, as a
 * record of what each account asked for.
 */

/* Campaigns with a scene on a map: the map cannot be deleted while any are. */
CREATE OR REPLACE FUNCTION gw.map_campaigns(
  _account_id BIGINT,
  _map_id INT) RETURNS TABLE (campaign_id BIGINT, name TEXT, account_id BIGINT) AS
$$
BEGIN
  RETURN QUERY
  SELECT DISTINCT c.campaign_id, c.name, c.account_id
  FROM gw.scene s
  JOIN gw.campaign c ON c.campaign_id = s.campaign_id
  WHERE s.map_account_id = _account_id AND s.map_id = _map_id
  ORDER BY c.campaign_id;
END;
$$ LANGUAGE PLPGSQL;

/* The owner deletes a map no scene is on; false if it is not theirs, or a scene is on it. */
CREATE OR REPLACE FUNCTION gw.map_delete(
  _account_id BIGINT,
  _map_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  PERFORM 1 FROM gw.map m
  WHERE m.account_id = _account_id AND m.map_id = _map_id AND m.library_id IS NULL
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
 */
CREATE OR REPLACE FUNCTION gw.campaign_delete(
  _account_id BIGINT,
  _campaign_id BIGINT) RETURNS BOOLEAN AS
$$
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

  UPDATE gw.campaign c SET current_scene_id = NULL WHERE c.campaign_id = _campaign_id;
  DELETE FROM gw.scene_event e WHERE e.campaign_id = _campaign_id;
  DELETE FROM gw.scene s WHERE s.campaign_id = _campaign_id;
  DELETE FROM gw.campaign c WHERE c.campaign_id = _campaign_id;
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;
