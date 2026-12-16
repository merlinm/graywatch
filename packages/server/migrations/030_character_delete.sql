/*
 * Deleting a character, for good: its owner does it from the home page. Not
 * while it is in a campaign (waiting or playing), so no campaign or map
 * loses it from under the table: it leaves the campaign first. Its events
 * and pictures go with it; the intents that made them stay, as a record of
 * what the account asked for.
 */

/* drops data: a deleted character's events and row (its pictures by cascade). */
CREATE OR REPLACE FUNCTION gw.character_delete(
  _account_id BIGINT,
  _character_id BIGINT) RETURNS TEXT AS
$$
BEGIN
  PERFORM 1
  FROM gw.character ch
  WHERE ch.character_id = _character_id AND ch.account_id = _account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  PERFORM 1
  FROM gw.campaign_character cc
  WHERE cc.character_id = _character_id AND cc.status IN ('pending', 'approved');
  IF FOUND THEN
    RETURN 'in_campaign';
  END IF;

  DELETE FROM gw.character_event e WHERE e.character_id = _character_id;
  DELETE FROM gw.character ch WHERE ch.character_id = _character_id;
  RETURN 'ok';
END;
$$ LANGUAGE PLPGSQL;
