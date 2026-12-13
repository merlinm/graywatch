/*
 * The name every other player sees: the account's own, chosen on the
 * account page, not the sign-in provider's, and unique on the server
 * (letter case aside). A new account starts as "Adventurer <n>".
 */

/* Names already the same, but for case: the later accounts get their number added. */
UPDATE gw.account a SET
  display_name = left(a.display_name, 70) || ' ' || a.account_id
WHERE EXISTS (
  SELECT 1 FROM gw.account b
  WHERE lower(b.display_name) = lower(a.display_name) AND b.account_id < a.account_id);

CREATE UNIQUE INDEX account_display_name_unique ON gw.account (lower(display_name));

/* A name nobody has yet: the one asked for, or it with the first free number after it. */
CREATE OR REPLACE FUNCTION gw.account_free_name(
  _name TEXT) RETURNS TEXT AS
$$
DECLARE
  _n INT := 1;
  _try TEXT := _name;
BEGIN
  WHILE EXISTS (SELECT 1 FROM gw.account a WHERE lower(a.display_name) = lower(_try)) LOOP
    _n := _n + 1;
    _try := _name || ' ' || _n;
  END LOOP;
  RETURN _try;
END;
$$ LANGUAGE PLPGSQL;

CREATE OR REPLACE FUNCTION gw.account_create(
  _display_name TEXT,
  account_id OUT BIGINT) AS
$$
BEGIN
  INSERT INTO gw.account (display_name)
  VALUES (gw.account_free_name(_display_name))
  RETURNING account.account_id INTO account_create.account_id;
END;
$$ LANGUAGE PLPGSQL;

/*
 * The account a provider's person signs in as, made on their first
 * sign-in. Its name is not the provider's (the person's real name, as a
 * rule): it starts as "Adventurer <n>" until they choose one.
 */
DROP FUNCTION gw.account_login(TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION gw.account_login(
  _provider TEXT,
  _subject TEXT,
  _email TEXT,
  account_id OUT BIGINT) AS
$$
BEGIN
  /* Two first sign-ins at once make one account, not two; and two new accounts take two names. */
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

  PERFORM pg_advisory_xact_lock(hashtext('gw.account name'));
  account_id := gw.account_create('Adventurer');

  INSERT INTO gw.account_login (provider, subject, account_id, email)
  VALUES (_provider, _subject, account_login.account_id, _email);
END;
$$ LANGUAGE PLPGSQL;

/* The account takes a new name; false if another account has it (letter case aside). */
CREATE OR REPLACE FUNCTION gw.account_rename(
  _account_id BIGINT,
  _name TEXT) RETURNS BOOLEAN AS
$$
BEGIN
  UPDATE gw.account a SET
    display_name = _name
  WHERE a.account_id = _account_id;
  RETURN FOUND;
EXCEPTION
  WHEN unique_violation THEN
    RETURN false;
END;
$$ LANGUAGE PLPGSQL;
