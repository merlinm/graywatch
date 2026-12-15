/*
 * A campaign's Discord channel: the GM gives a channel's webhook address,
 * and the server posts there what the GM picked (the table's chat, dice
 * rolls, whose turn it is). The address lets anyone holding it post to the
 * channel, so it is kept apart from the campaign's settings, which every
 * member reads: only the GM sees whether one is set, and never all of it.
 */

CREATE TABLE gw.campaign_discord (
  campaign_id BIGINT PRIMARY KEY REFERENCES gw.campaign ON DELETE CASCADE,
  webhook_url TEXT NOT NULL,
  chat BOOLEAN NOT NULL DEFAULT TRUE,
  rolls BOOLEAN NOT NULL DEFAULT FALSE,
  turns BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT campaign_discord_webhook
    CHECK (webhook_url ~ '^https://((ptb|canary)\.)?discord(app)?\.com/api/webhooks/[0-9]{1,30}/[A-Za-z0-9_-]{1,100}$')
);

/*
 * The GM sets the channel and what goes to it. _webhook_url: a new address;
 * NULL keeps the one set; '' takes the channel away. False when the account
 * is not the campaign's GM.
 */
CREATE OR REPLACE FUNCTION gw.campaign_discord_set(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _webhook_url TEXT,
  _chat BOOLEAN,
  _rolls BOOLEAN,
  _turns BOOLEAN) RETURNS BOOLEAN AS
$$
BEGIN
  IF gw.member_role(_campaign_id, _account_id) IS DISTINCT FROM 'gm' THEN
    RETURN FALSE;
  END IF;
  IF _webhook_url = '' THEN
    DELETE FROM gw.campaign_discord d
    WHERE d.campaign_id = _campaign_id;
  ELSIF _webhook_url IS NULL THEN
    UPDATE gw.campaign_discord d SET
      chat = _chat,
      rolls = _rolls,
      turns = _turns
    WHERE d.campaign_id = _campaign_id;
  ELSE
    INSERT INTO gw.campaign_discord AS d (campaign_id, webhook_url, chat, rolls, turns)
    VALUES (_campaign_id, _webhook_url, _chat, _rolls, _turns)
    ON CONFLICT (campaign_id) DO UPDATE SET
      webhook_url = excluded.webhook_url,
      chat = excluded.chat,
      rolls = excluded.rolls,
      turns = excluded.turns;
  END IF;
  RETURN TRUE;
END;
$$ LANGUAGE PLPGSQL;

/* A scene as its page reads it (017), now saying whether the table's chat goes to Discord. */
DROP FUNCTION gw.scene_read(BIGINT, INT, BIGINT);
CREATE FUNCTION gw.scene_read(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT) RETURNS TABLE (
    role TEXT,
    is_open BOOLEAN,
    current INT,
    state JSONB,
    characters JSONB,
    members JSONB,
    discord_chat BOOLEAN) AS
$$
  SELECT
    gw.member_role(c.campaign_id, _account_id)::TEXT,
    c.is_open,
    gw.campaign_current(c.campaign_id),
    s.state,
    (
      SELECT coalesce(jsonb_object_agg(h.character_id::TEXT, h.state), '{}')
      FROM gw.character h
      WHERE
        h.state IS NOT NULL
        AND h.character_id IN (
          SELECT t.key::BIGINT
          FROM jsonb_each(s.state->'tokens') t
          WHERE
            t.value->>'kind' = 'character'
            AND t.key ~ '^[1-9][0-9]{0,14}$')
    ),
    (
      SELECT coalesce(
        jsonb_agg(
          jsonb_build_object(
            'accountId', m.account_id,
            'displayName', a.display_name,
            'role', m.role)
          ORDER BY m.role, a.display_name),
        '[]')
      FROM gw.campaign_member m
      JOIN gw.account a ON a.account_id = m.account_id
      WHERE m.campaign_id = c.campaign_id
    ),
    EXISTS (
      SELECT 1
      FROM gw.campaign_discord d
      WHERE d.campaign_id = c.campaign_id AND d.chat)
  FROM gw.campaign c
  LEFT JOIN gw.scene s
    ON s.campaign_id = c.campaign_id AND s.scene_id = _scene_id
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL STABLE;
