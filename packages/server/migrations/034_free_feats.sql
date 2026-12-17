/*
 * Free feats: the character levels at which a campaign gives each of its
 * characters a feat besides what their classes give. Set by the GM; each
 * character in the campaign then takes the new levels onto itself.
 */

/* The levels, and the characters in the campaign (waiting or approved). */
CREATE OR REPLACE FUNCTION gw.campaign_free_feats_set(
  _campaign_id BIGINT,
  _levels JSONB)
RETURNS TABLE (
  character_id BIGINT) AS
$$
BEGIN
  UPDATE gw.campaign c SET
    settings = c.settings || jsonb_build_object('freeFeats', _levels)
  WHERE c.campaign_id = _campaign_id;

  RETURN QUERY SELECT
    cc.character_id
  FROM gw.campaign_character cc
  WHERE cc.campaign_id = _campaign_id
    AND cc.status IN ('pending', 'approved')
  ORDER BY cc.character_id;
END;
$$ LANGUAGE PLPGSQL;
