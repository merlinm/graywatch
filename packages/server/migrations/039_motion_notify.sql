/*
 * The GM's movement settings reach pages already open: setting them tells
 * every open page of the campaign (NOTIFY), which takes them up at once.
 */
CREATE OR REPLACE FUNCTION gw.campaign_motion_set(
  _campaign_id BIGINT,
  _motion JSONB) RETURNS VOID AS
$$
  UPDATE gw.campaign SET
    settings = settings || jsonb_build_object('motion', _motion)
  WHERE campaign_id = _campaign_id;

  SELECT pg_notify(
    'graywatch_events',
    jsonb_build_object(
      'op', 'motion',
      'campaignId', _campaign_id,
      'motion', _motion)::TEXT);
$$ LANGUAGE SQL;
