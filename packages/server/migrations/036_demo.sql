/*
 * The demo battle: each account's own private copy, offered in the welcome
 * window. A bot account plays the other side (the GM, or the rest of the
 * party); it is never offered at sign-in.
 */

ALTER TABLE gw.account ADD COLUMN bot BOOLEAN NOT NULL DEFAULT FALSE;

/* An account's demo: its campaign and map, which side it plays, and the characters made for it. */
CREATE TABLE gw.demo (
  account_id BIGINT PRIMARY KEY REFERENCES gw.account ON DELETE CASCADE,
  campaign_id BIGINT NOT NULL REFERENCES gw.campaign ON DELETE CASCADE,
  scene_id INT NOT NULL,
  side TEXT NOT NULL,
  character_ids BIGINT[] NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT demo_side
    CHECK (side IN ('player', 'gm'))
);

/* The bot account, made the first time it is needed. */
CREATE OR REPLACE FUNCTION gw.demo_bot() RETURNS BIGINT AS
$$
DECLARE
  _id BIGINT;
BEGIN
  SELECT
    a.account_id
  INTO _id
  FROM gw.account a
  WHERE a.bot
  ORDER BY a.account_id
  LIMIT 1;

  IF _id IS NULL THEN
    INSERT INTO gw.account (display_name, bot, show_welcome)
    VALUES ('Graywatch (demo)', TRUE, FALSE)
    RETURNING account_id INTO _id;
  END IF;
  RETURN _id;
END;
$$ LANGUAGE PLPGSQL;

/*
 * drops data: an old demo's characters (events and rows), once its campaign
 * is deleted (which takes the demo's row with it).
 */
CREATE OR REPLACE FUNCTION gw.demo_forget(
  _character_ids BIGINT[]) RETURNS VOID AS
$$
BEGIN
  PERFORM gw.character_delete(ch.account_id, ch.character_id)
  FROM gw.character ch
  WHERE ch.character_id = ANY(_character_ids);
END;
$$ LANGUAGE PLPGSQL;

/* The new demo, in place of any old one. */
CREATE OR REPLACE FUNCTION gw.demo_set(
  _account_id BIGINT,
  _campaign_id BIGINT,
  _scene_id INT,
  _side TEXT,
  _character_ids BIGINT[]) RETURNS VOID AS
$$
BEGIN
  INSERT INTO gw.demo (account_id, campaign_id, scene_id, side, character_ids)
  VALUES (_account_id, _campaign_id, _scene_id, _side, _character_ids)
  ON CONFLICT (account_id) DO UPDATE SET
    campaign_id = excluded.campaign_id,
    scene_id = excluded.scene_id,
    side = excluded.side,
    character_ids = excluded.character_ids,
    created = now();
END;
$$ LANGUAGE PLPGSQL;
