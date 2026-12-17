/*
 * How moves show on the map, the GM's say for the whole campaign: in an
 * encounter and out of one, each walked along its path or shown at once,
 * and the walking pace (slow, medium or fast). Kept in the campaign's
 * settings as motion = { combat: { walk, speed }, explore: { walk, speed } }.
 */
CREATE OR REPLACE FUNCTION gw.campaign_motion_set(
  _campaign_id BIGINT,
  _motion JSONB) RETURNS VOID AS
$$
  UPDATE gw.campaign SET
    settings = settings || jsonb_build_object('motion', _motion)
  WHERE campaign_id = _campaign_id;
$$ LANGUAGE SQL;
