/*
 * Demo battles left nothing behind only while each new demo found the old
 * one in gw.demo. That row goes with its campaign, so a demo the newcomer
 * ran as the GM and then deleted from the campaign page left its party
 * behind (the bot's characters, let go from the campaign); and a demo whose
 * setting up failed half way left a campaign nothing pointed at.
 *
 * Now each demo campaign is written down as soon as it is made, and each
 * character as soon as it is made for it, in a ledger that outlives the
 * campaign. A new demo clears every one the account has started; deleting
 * a demo campaign takes the characters made for it with it.
 */

/* Every demo campaign an account has started and not yet cleared, with the characters made for it. */
CREATE TABLE gw.demo_made (
  account_id BIGINT NOT NULL REFERENCES gw.account ON DELETE CASCADE,
  campaign_id BIGINT NOT NULL,
  character_ids BIGINT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (account_id, campaign_id)
);
CREATE INDEX demo_made_campaign ON gw.demo_made (campaign_id);

/* The demos there are now. */
INSERT INTO gw.demo_made (account_id, campaign_id, character_ids)
SELECT d.account_id, d.campaign_id, d.character_ids
FROM gw.demo d;

/*
 * Demos left behind before: campaigns of the demo's name that an account
 * made (run as the GM), or that the bot made and the account joined (run
 * as a player), with the characters in them that were made for the demo:
 * the bot's, and as a player the account's own one of the party.
 */
INSERT INTO gw.demo_made (account_id, campaign_id, character_ids)
SELECT
  o.account_id,
  c.campaign_id,
  ARRAY(
    SELECT cc.character_id
    FROM gw.campaign_character cc
    JOIN gw.character ch ON ch.character_id = cc.character_id
    JOIN gw.account a ON a.account_id = ch.account_id
    WHERE cc.campaign_id = c.campaign_id AND a.bot)
FROM gw.campaign c
JOIN gw.account o ON o.account_id = c.account_id
WHERE c.name = 'Demo: The Broken Lookout' AND NOT o.bot
ON CONFLICT DO NOTHING;

INSERT INTO gw.demo_made (account_id, campaign_id, character_ids)
SELECT
  m.account_id,
  c.campaign_id,
  ARRAY(
    SELECT cc.character_id
    FROM gw.campaign_character cc
    JOIN gw.character ch ON ch.character_id = cc.character_id
    JOIN gw.account a ON a.account_id = ch.account_id
    WHERE cc.campaign_id = c.campaign_id
      AND (a.bot OR (ch.account_id = m.account_id AND ch.name IN ('Garrick Thornfield', 'Nell Brightwhisker', 'Sister Maren Ashby', 'Tansy Longleap', 'Ash Redfern'))))
FROM gw.campaign c
JOIN gw.account o ON o.account_id = c.account_id
JOIN gw.campaign_member m ON m.campaign_id = c.campaign_id
JOIN gw.account ma ON ma.account_id = m.account_id
WHERE c.name = 'Demo: The Broken Lookout' AND o.bot AND NOT ma.bot
ON CONFLICT DO NOTHING;

/*
 * drops data: the bot's characters that are in no campaign and no demo:
 * the parties of demos deleted from the campaign page, which nobody can
 * reach or play.
 */
SELECT gw.character_delete(ch.account_id, ch.character_id)
FROM gw.character ch
JOIN gw.account a ON a.account_id = ch.account_id
WHERE a.bot
  AND NOT EXISTS (
    SELECT 1 FROM gw.campaign_character cc
    WHERE cc.character_id = ch.character_id AND cc.status IN ('pending', 'approved'))
  AND NOT EXISTS (
    SELECT 1 FROM gw.demo_made d
    WHERE ch.character_id = ANY(d.character_ids));

/* A demo campaign made, or a character made for it: written down at once. */
CREATE OR REPLACE FUNCTION gw.demo_made_add(
  _account_id BIGINT,
  _campaign_id BIGINT,
  _character_id BIGINT) RETURNS VOID AS
$$
BEGIN
  INSERT INTO gw.demo_made AS d (account_id, campaign_id, character_ids)
  VALUES (_account_id, _campaign_id, CASE WHEN _character_id IS NULL THEN '{}'::BIGINT[] ELSE ARRAY[_character_id] END)
  ON CONFLICT (account_id, campaign_id) DO UPDATE SET
    character_ids = CASE WHEN _character_id IS NULL OR _character_id = ANY(d.character_ids) THEN d.character_ids ELSE d.character_ids || _character_id END;
END;
$$ LANGUAGE PLPGSQL;

/* The account's demo campaigns to clear, with who made each (null: already deleted). */
CREATE OR REPLACE FUNCTION gw.demo_made_of(
  _account_id BIGINT) RETURNS TABLE (campaign_id BIGINT, maker BIGINT) AS
$$
BEGIN
  RETURN QUERY
  SELECT d.campaign_id, c.account_id
  FROM gw.demo_made d
  LEFT JOIN gw.campaign c ON c.campaign_id = d.campaign_id
  WHERE d.account_id = _account_id
  ORDER BY d.campaign_id;
END;
$$ LANGUAGE PLPGSQL;

/*
 * drops data: a demo campaign's characters (events and rows), once it is
 * deleted or gone, and its line in the ledger. One still in another
 * campaign stays.
 */
CREATE OR REPLACE FUNCTION gw.demo_drop(
  _campaign_id BIGINT) RETURNS VOID AS
$$
BEGIN
  PERFORM gw.character_delete(ch.account_id, ch.character_id)
  FROM gw.demo_made d
  JOIN gw.character ch ON ch.character_id = ANY(d.character_ids)
  WHERE d.campaign_id = _campaign_id;
  DELETE FROM gw.demo_made d WHERE d.campaign_id = _campaign_id;
END;
$$ LANGUAGE PLPGSQL;

/*
 * The campaign's maker deletes it; false if it is not theirs. Characters
 * must have left it first (no pending or approved attachment remains).
 * Copies of built-in maps its scenes leave unused go with it; a demo's
 * characters too.
 */
CREATE OR REPLACE FUNCTION gw.campaign_delete(
  _account_id BIGINT,
  _campaign_id BIGINT) RETURNS BOOLEAN AS
$$
DECLARE
  _owners BIGINT[];
  _ids INT[];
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

  SELECT array_agg(x.map_account_id), array_agg(x.map_id) INTO _owners, _ids
  FROM (
    SELECT DISTINCT s.map_account_id, s.map_id
    FROM gw.scene s
    WHERE s.campaign_id = _campaign_id AND s.map_account_id IS NOT NULL) x;

  UPDATE gw.campaign c SET current_scene_id = NULL WHERE c.campaign_id = _campaign_id;
  DELETE FROM gw.scene_event e WHERE e.campaign_id = _campaign_id;
  DELETE FROM gw.scene s WHERE s.campaign_id = _campaign_id;
  DELETE FROM gw.campaign c WHERE c.campaign_id = _campaign_id;

  FOR i IN 1 .. coalesce(array_length(_ids, 1), 0) LOOP
    PERFORM gw.map_copy_drop(_owners[i], _ids[i]);
  END LOOP;
  PERFORM gw.demo_drop(_campaign_id);
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;
