/*
 * Whether the account sees the welcome window after it signs in. On for
 * every account until its player ticks "Don't show this again"; the account
 * page turns it back on.
 */

ALTER TABLE gw.account ADD COLUMN show_welcome BOOLEAN NOT NULL DEFAULT TRUE;

CREATE OR REPLACE FUNCTION gw.account_set_show_welcome(
  _account_id BIGINT,
  _show_welcome BOOLEAN) RETURNS VOID AS
$$
BEGIN
  UPDATE gw.account a SET
    show_welcome = _show_welcome
  WHERE a.account_id = _account_id;
END;
$$ LANGUAGE PLPGSQL;
