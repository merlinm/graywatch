/*
 * The Discord channel, finer: rather than three switches, the kinds of log
 * line that go (sends: chat, rolls, attacks, saves, damage, spells,
 * conditions, turns, combat, other), and a switch to pause it all (active)
 * without losing the address.
 */

ALTER TABLE gw.campaign_discord
  ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN sends TEXT[] NOT NULL DEFAULT '{chat}';

UPDATE gw.campaign_discord d SET
  sends = array_remove(array[
    CASE WHEN d.chat THEN 'chat' END,
    CASE WHEN d.rolls THEN 'rolls' END,
    CASE WHEN d.turns THEN 'turns' END], NULL);

/* drops data: the chat, rolls and turns switches, once copied into sends just above. */
ALTER TABLE gw.campaign_discord
  DROP COLUMN chat,
  DROP COLUMN rolls,
  DROP COLUMN turns,
  ADD CONSTRAINT campaign_discord_sends
    CHECK (sends <@ '{chat,rolls,attacks,saves,damage,spells,conditions,turns,combat,other}'::TEXT[]);

DROP FUNCTION gw.campaign_discord_set(BIGINT, BIGINT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN);

/*
 * The GM sets the channel and what goes to it. _webhook_url: a new address;
 * NULL keeps the one set; '' takes the channel away. False when the account
 * is not the campaign's GM.
 */
CREATE FUNCTION gw.campaign_discord_set(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _webhook_url TEXT,
  _active BOOLEAN,
  _sends TEXT[]) RETURNS BOOLEAN AS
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
      active = _active,
      sends = _sends
    WHERE d.campaign_id = _campaign_id;
  ELSE
    INSERT INTO gw.campaign_discord AS d (campaign_id, webhook_url, active, sends)
    VALUES (_campaign_id, _webhook_url, _active, _sends)
    ON CONFLICT (campaign_id) DO UPDATE SET
      webhook_url = excluded.webhook_url,
      active = excluded.active,
      sends = excluded.sends;
  END IF;
  RETURN TRUE;
END;
$$ LANGUAGE PLPGSQL;

/* A scene as its page reads it: its chat goes to Discord when the channel is on and sends chat. */
CREATE OR REPLACE FUNCTION gw.scene_read(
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
      WHERE
        d.campaign_id = c.campaign_id
        AND d.active
        AND 'chat' = ANY(d.sends))
  FROM gw.campaign c
  LEFT JOIN gw.scene s
    ON s.campaign_id = c.campaign_id AND s.scene_id = _scene_id
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL STABLE;
