/*
 * Signing in with an outside provider (Google). A login is the provider's
 * own key for a person (Google's "sub"), never their email, which can
 * change; it belongs to one account. The first sign-in makes the account.
 */

CREATE TABLE gw.account_login (
  provider TEXT,
  subject TEXT,
  account_id BIGINT NOT NULL REFERENCES gw.account ON DELETE CASCADE,
  email TEXT,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);

CREATE INDEX account_login_account ON gw.account_login (account_id);

/* The account a provider's person signs in as, made on their first sign-in. */
CREATE OR REPLACE FUNCTION gw.account_login(
  _provider TEXT,
  _subject TEXT,
  _email TEXT,
  _display_name TEXT,
  account_id OUT BIGINT) AS
$$
BEGIN
  /* Two first sign-ins at once make one account, not two. */
  PERFORM pg_advisory_xact_lock(hashtext(_provider || ':' || _subject));

  UPDATE gw.account_login l SET
    email = _email,
    last_seen = now()
  WHERE l.provider = _provider
    AND l.subject = _subject
  RETURNING l.account_id INTO account_login.account_id;
  IF FOUND THEN
    RETURN;
  END IF;

  INSERT INTO gw.account (display_name)
  VALUES (left(coalesce(nullif(btrim(_display_name), ''), nullif(split_part(_email, '@', 1), ''), 'Adventurer'), 80))
  RETURNING account.account_id INTO account_login.account_id;

  INSERT INTO gw.account_login (provider, subject, account_id, email)
  VALUES (_provider, _subject, account_login.account_id, _email);
END;
$$ LANGUAGE PLPGSQL;
