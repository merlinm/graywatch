/*
 * The site's admin (whoever holds GRAYWATCH_ADMIN_TOKEN) can ban an account:
 * its sign-ins and open tabs end, and it cannot sign in again until unbanned.
 */
ALTER TABLE gw.account ADD COLUMN banned TIMESTAMPTZ;

/* The account a sign-in token belongs to, while the sign-in lasts and the account is not banned. */
CREATE OR REPLACE FUNCTION gw.session_account(
  _token_hash BYTEA) RETURNS BIGINT AS
$$
  SELECT s.account_id
  FROM gw.session s
  JOIN gw.account a ON a.account_id = s.account_id
  WHERE s.token_hash = _token_hash
    AND s.ended IS NULL
    AND a.banned IS NULL;
$$ LANGUAGE SQL STABLE;

/* Ban (ending every session it has) or unban an account; false if there is no such account. */
CREATE OR REPLACE FUNCTION gw.account_ban(
  _account_id BIGINT,
  _ban BOOLEAN) RETURNS BOOLEAN AS
$$
BEGIN
  UPDATE gw.account a SET
    banned = CASE WHEN _ban THEN coalesce(a.banned, now()) END
  WHERE a.account_id = _account_id
    AND NOT a.bot;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF _ban THEN
    UPDATE gw.session s SET
      ended = now()
    WHERE s.account_id = _account_id
      AND s.ended IS NULL;
  END IF;
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/* Every player's account, for the admin's list: who they are, when they came, what they have. */
CREATE OR REPLACE FUNCTION gw.admin_accounts()
RETURNS TABLE (
  account_id BIGINT,
  display_name TEXT,
  emails TEXT[],
  created TIMESTAMPTZ,
  last_seen TIMESTAMPTZ,
  banned TIMESTAMPTZ,
  campaigns INT,
  characters INT) AS
$$
  SELECT
    a.account_id,
    a.display_name,
    coalesce(l.emails, '{}'),
    a.created,
    greatest(s.last_seen, l.last_seen),
    a.banned,
    (SELECT count(*)::INT FROM gw.campaign_member m WHERE m.account_id = a.account_id),
    (SELECT count(*)::INT FROM gw.character c WHERE c.account_id = a.account_id)
  FROM gw.account a
  LEFT JOIN LATERAL (
    SELECT
      array_agg(DISTINCT l.email) FILTER (WHERE l.email IS NOT NULL) AS emails,
      max(l.last_seen) AS last_seen
    FROM gw.account_login l
    WHERE l.account_id = a.account_id
  ) l ON true
  LEFT JOIN LATERAL (
    SELECT max(s.created) AS last_seen
    FROM gw.session s
    WHERE s.account_id = a.account_id
  ) s ON true
  WHERE NOT a.bot
  ORDER BY a.account_id;
$$ LANGUAGE SQL STABLE;
