/*
 * Rulesets: a campaign is played by 5e, or by the Graywatch rules
 * (settings.ruleset = 'talents'). Chosen as it is made, never changed;
 * every campaign from before is 5e, which is no setting at all.
 */

DROP FUNCTION gw.campaign_create(BIGINT, TEXT);

/* A campaign, with the account that makes it as its GM. No ruleset: 5e. */
CREATE FUNCTION gw.campaign_create(
  _account_id BIGINT,
  _name TEXT,
  _ruleset TEXT,
  campaign_id OUT BIGINT) AS
$$
BEGIN
  IF _ruleset IS NOT NULL AND _ruleset <> 'talents' THEN
    RAISE EXCEPTION 'unknown ruleset %', _ruleset;
  END IF;

  INSERT INTO gw.campaign AS c (name, account_id, settings)
  VALUES (
    _name,
    _account_id,
    CASE
      WHEN _ruleset IS NULL THEN '{}'::JSONB
      ELSE jsonb_build_object('ruleset', _ruleset)
    END)
  RETURNING c.campaign_id INTO campaign_id;

  INSERT INTO gw.campaign_member (campaign_id, account_id, role)
  VALUES (campaign_create.campaign_id, _account_id, 'gm');
END;
$$ LANGUAGE PLPGSQL;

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
  background TEXT,
  ruleset TEXT) AS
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
     LIMIT 1),
    c.settings->>'ruleset'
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
