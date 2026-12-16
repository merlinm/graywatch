/*
 * The campaigns listed as looking for players carry whether they are open
 * (players can be on a map now) and a picture for their card: the background of the scene the players are shown (else the first
 * scene's). The client shows only pictures anyone may see (built-in art, a
 * library map's); a campaign's own uploads stay with its members.
 */

DROP FUNCTION gw.campaigns_looking(BIGINT);

/* Campaigns listed for an account: looking for players, not its own, and not ones it was removed from. */
CREATE FUNCTION gw.campaigns_looking(
  _account_id BIGINT)
RETURNS TABLE (
  campaign_id BIGINT,
  name TEXT,
  gm_name TEXT,
  players INT,
  approval_required BOOLEAN,
  is_open BOOLEAN,
  background TEXT) AS
$$
  SELECT
    c.campaign_id,
    c.name,
    (SELECT a.display_name
     FROM gw.campaign_member g
     JOIN gw.account a ON a.account_id = g.account_id
     WHERE g.campaign_id = c.campaign_id AND g.role = 'gm'
     ORDER BY g.account_id
     LIMIT 1),
    (SELECT count(*)::INT
     FROM gw.campaign_member p
     WHERE p.campaign_id = c.campaign_id AND p.role = 'player'),
    coalesce((c.settings->>'approvalRequired')::BOOLEAN, true),
    c.is_open,
    (SELECT s.state->>'background'
     FROM gw.scene s
     WHERE s.campaign_id = c.campaign_id
     ORDER BY s.scene_id IS NOT DISTINCT FROM gw.campaign_current(c.campaign_id) DESC, s.scene_id
     LIMIT 1)
  FROM gw.campaign c
  WHERE c.looking_for_players
    AND NOT EXISTS (
      SELECT 1
      FROM gw.campaign_member m
      WHERE m.campaign_id = c.campaign_id AND m.account_id = _account_id)
    AND NOT EXISTS (
      SELECT 1
      FROM gw.campaign_removed r
      WHERE r.campaign_id = c.campaign_id AND r.account_id = _account_id)
  ORDER BY c.campaign_id DESC
  LIMIT 60;
$$ LANGUAGE SQL STABLE;
