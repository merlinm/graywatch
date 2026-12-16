/*
 * Campaigns looking for players: the GM can list a campaign on everyone's
 * home page, and anyone signed in can join it from there as a player.
 * Whether their characters then wait for the GM is the campaign's rule
 * approvalRequired, kept in its settings. A player the GM has removed is
 * remembered, so the campaign is not offered to them again; an invite
 * link from the GM lets them back in.
 */

ALTER TABLE gw.campaign ADD COLUMN looking_for_players BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX campaign_looking ON gw.campaign (campaign_id)
WHERE looking_for_players;

CREATE TABLE gw.campaign_removed (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  removed TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, account_id)
);

/* The GM's joining settings: listed for players or not, and whether characters wait for approval. */
CREATE OR REPLACE FUNCTION gw.campaign_joining_set(
  _campaign_id BIGINT,
  _looking BOOLEAN,
  _approval_required BOOLEAN) RETURNS VOID AS
$$
  UPDATE gw.campaign SET
    looking_for_players = _looking,
    settings = settings || jsonb_build_object('approvalRequired', _approval_required)
  WHERE campaign_id = _campaign_id;
$$ LANGUAGE SQL;

/* Campaigns listed for an account: looking for players, not its own, and not ones it was removed from. */
CREATE OR REPLACE FUNCTION gw.campaigns_looking(
  _account_id BIGINT)
RETURNS TABLE (
  campaign_id BIGINT,
  name TEXT,
  gm_name TEXT,
  players INT,
  approval_required BOOLEAN) AS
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
    coalesce((c.settings->>'approvalRequired')::BOOLEAN, true)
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

/*
 * Joins a campaign that is looking for players, as a player. FALSE when it
 * is not looking, or the account was removed from it. Someone already in it
 * keeps their role.
 */
CREATE OR REPLACE FUNCTION gw.campaign_join_listed(
  _campaign_id BIGINT,
  _account_id BIGINT) RETURNS BOOLEAN AS
$$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM gw.campaign c
    WHERE c.campaign_id = _campaign_id AND c.looking_for_players)
  OR EXISTS (
    SELECT 1
    FROM gw.campaign_removed r
    WHERE r.campaign_id = _campaign_id AND r.account_id = _account_id)
  THEN
    RETURN false;
  END IF;

  INSERT INTO gw.campaign_member (campaign_id, account_id, role)
  VALUES (_campaign_id, _account_id, 'player')
  ON CONFLICT ON CONSTRAINT campaign_member_pkey DO NOTHING;
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/* The GM removes a player: they leave the campaign, and it is remembered. */
CREATE OR REPLACE FUNCTION gw.campaign_member_remove(
  _campaign_id BIGINT,
  _account_id BIGINT) RETURNS VOID AS
$$
BEGIN
  DELETE FROM gw.campaign_member m
  WHERE m.campaign_id = _campaign_id
    AND m.account_id = _account_id
    AND m.role = 'player';

  INSERT INTO gw.campaign_removed (campaign_id, account_id)
  VALUES (_campaign_id, _account_id)
  ON CONFLICT ON CONSTRAINT campaign_removed_pkey DO UPDATE SET removed = now();
END;
$$ LANGUAGE PLPGSQL;

/* An invite link from the GM lets a removed player back in. */
CREATE OR REPLACE FUNCTION gw.invite_accept(
  _code TEXT,
  _account_id BIGINT,
  campaign_id OUT BIGINT) AS
$$
BEGIN
  SELECT c.campaign_id INTO campaign_id
  FROM gw.campaign c
  WHERE c.invite_code = _code;

  IF campaign_id IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM gw.campaign_removed r
  WHERE r.campaign_id = invite_accept.campaign_id
    AND r.account_id = _account_id;

  INSERT INTO gw.campaign_member (campaign_id, account_id, role)
  VALUES (invite_accept.campaign_id, _account_id, 'player')
  ON CONFLICT ON CONSTRAINT campaign_member_pkey DO NOTHING;
END;
$$ LANGUAGE PLPGSQL;
