/*
 * Lore: a campaign's handouts and background, text or a picture.
 *
 * The GM uploads lore (or a campaign package brings it), then reveals each
 * piece to every player or to chosen ones. A player sees only what was
 * revealed to them; GM-only lore (guides, secrets) is never revealed. A
 * reveal tells every open page of the campaign (NOTIFY), so the players it
 * was shown to see it at once.
 *
 * Text is Markdown, kept to what the book viewer shows. A picture is a
 * campaign picture of kind 'lore'.
 */

ALTER TABLE gw.campaign_asset DROP CONSTRAINT campaign_asset_kind_check;
ALTER TABLE gw.campaign_asset ADD CONSTRAINT campaign_asset_kind CHECK (kind IN ('token', 'map', 'lore'));

ALTER TABLE gw.campaign ADD COLUMN next_lore_id INT NOT NULL DEFAULT 1;

CREATE TABLE gw.lore (
  campaign_id BIGINT REFERENCES gw.campaign ON DELETE CASCADE,
  lore_id INT,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT,
  asset_id INT,
  gm_only BOOLEAN NOT NULL DEFAULT false,
  /* Shown to every player, now and later. */
  revealed_all BOOLEAN NOT NULL DEFAULT false,
  /* Where it came from in a campaign package (package/path), so installing again replaces it. */
  package_ref TEXT,
  position INT NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, lore_id),
  FOREIGN KEY (campaign_id, asset_id) REFERENCES gw.campaign_asset,
  UNIQUE (campaign_id, package_ref),
  CONSTRAINT lore_title CHECK (length(title) BETWEEN 1 AND 120),
  CONSTRAINT lore_kind CHECK (kind IN ('text', 'image')),
  CONSTRAINT lore_body CHECK ((kind = 'text') = (body IS NOT NULL) AND length(body) <= 200000),
  CONSTRAINT lore_image CHECK ((kind = 'image') = (asset_id IS NOT NULL)),
  CONSTRAINT lore_secret CHECK (NOT (gm_only AND revealed_all))
);

/* Shown to one player. */
CREATE TABLE gw.lore_reveal (
  campaign_id BIGINT,
  lore_id INT,
  account_id BIGINT REFERENCES gw.account ON DELETE CASCADE,
  revealed TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, lore_id, account_id),
  FOREIGN KEY (campaign_id, lore_id) REFERENCES gw.lore ON DELETE CASCADE
);

/* Tells the campaign's open pages that lore changed; `to` (account ids, or null for all) are shown it now. */
CREATE OR REPLACE FUNCTION gw.lore_notify(
  _campaign_id BIGINT,
  _lore_id INT,
  _to BIGINT[],
  _shown BOOLEAN) RETURNS VOID AS
$$
  SELECT pg_notify(
    'graywatch_events',
    jsonb_build_object(
      'op', 'lore',
      'campaignId', _campaign_id,
      'loreId', _lore_id,
      'to', _to,
      'shown', _shown)::TEXT);
$$ LANGUAGE SQL;

/*
 * Adds lore, or (_lore_id given) changes it: title, gm_only, and the text or
 * picture when given. With _package_ref, the lore from that place in a
 * package is replaced if the campaign has it already. Returns the lore's id,
 * or null for lore that is not there.
 */
CREATE OR REPLACE FUNCTION gw.lore_put(
  _campaign_id BIGINT,
  _lore_id INT,
  _title TEXT,
  _kind TEXT,
  _body TEXT,
  _asset_id INT,
  _gm_only BOOLEAN,
  _package_ref TEXT,
  lore_id OUT INT) AS
$$
BEGIN
  IF _lore_id IS NULL AND _package_ref IS NOT NULL THEN
    SELECT l.lore_id INTO lore_put.lore_id
    FROM gw.lore l
    WHERE l.campaign_id = _campaign_id AND l.package_ref = _package_ref;
    _lore_id := lore_put.lore_id;
  END IF;

  IF _lore_id IS NOT NULL THEN
    UPDATE gw.lore l SET
      title = coalesce(_title, l.title),
      kind = coalesce(_kind, l.kind),
      body = CASE WHEN _kind = 'image' THEN NULL ELSE coalesce(_body, l.body) END,
      asset_id = CASE WHEN _kind = 'text' THEN NULL ELSE coalesce(_asset_id, l.asset_id) END,
      gm_only = coalesce(_gm_only, l.gm_only),
      revealed_all = l.revealed_all AND NOT coalesce(_gm_only, l.gm_only),
      updated = now()
    WHERE l.campaign_id = _campaign_id AND l.lore_id = _lore_id
    RETURNING l.lore_id INTO lore_put.lore_id;
    IF lore_put.lore_id IS NOT NULL AND coalesce(_gm_only, false) THEN
      DELETE FROM gw.lore_reveal r WHERE r.campaign_id = _campaign_id AND r.lore_id = _lore_id;
    END IF;
    RETURN;
  END IF;

  UPDATE gw.campaign c SET
    next_lore_id = c.next_lore_id + 1
  WHERE c.campaign_id = _campaign_id
  RETURNING c.next_lore_id - 1 INTO lore_put.lore_id;

  INSERT INTO gw.lore (campaign_id, lore_id, title, kind, body, asset_id, gm_only, package_ref, position)
  VALUES (_campaign_id, lore_put.lore_id, _title, _kind, _body, _asset_id, coalesce(_gm_only, false), _package_ref, lore_put.lore_id);
END;
$$ LANGUAGE PLPGSQL;

/*
 * Shows lore to every player (_to null) or to the players named, and tells
 * their pages; showing it again pops it up again. GM-only lore, and players
 * not in the campaign, are refused: returns false.
 */
CREATE OR REPLACE FUNCTION gw.lore_reveal(
  _campaign_id BIGINT,
  _lore_id INT,
  _to BIGINT[]) RETURNS BOOLEAN AS
$$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM gw.lore l
    WHERE l.campaign_id = _campaign_id AND l.lore_id = _lore_id AND NOT l.gm_only) THEN
    RETURN false;
  END IF;
  IF _to IS NULL THEN
    UPDATE gw.lore l SET
      revealed_all = true
    WHERE l.campaign_id = _campaign_id AND l.lore_id = _lore_id;
  ELSE
    IF EXISTS (
      SELECT 1 FROM unnest(_to) t(account_id)
      WHERE NOT EXISTS (
        SELECT 1 FROM gw.campaign_member m
        WHERE m.campaign_id = _campaign_id AND m.account_id = t.account_id AND m.role = 'player')) THEN
      RETURN false;
    END IF;
    INSERT INTO gw.lore_reveal (campaign_id, lore_id, account_id)
    SELECT _campaign_id, _lore_id, t.account_id
    FROM unnest(_to) t(account_id)
    ON CONFLICT DO NOTHING;
  END IF;
  PERFORM gw.lore_notify(_campaign_id, _lore_id, _to, true);
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/* Takes lore back from every player. Returns false for lore that is not there. */
CREATE OR REPLACE FUNCTION gw.lore_hide(
  _campaign_id BIGINT,
  _lore_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  UPDATE gw.lore l SET
    revealed_all = false
  WHERE l.campaign_id = _campaign_id AND l.lore_id = _lore_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  DELETE FROM gw.lore_reveal r WHERE r.campaign_id = _campaign_id AND r.lore_id = _lore_id;
  PERFORM gw.lore_notify(_campaign_id, _lore_id, '{}', false);
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/* Deletes lore. Returns false for lore that is not there. */
CREATE OR REPLACE FUNCTION gw.lore_delete(
  _campaign_id BIGINT,
  _lore_id INT) RETURNS BOOLEAN AS
$$
BEGIN
  DELETE FROM gw.lore l WHERE l.campaign_id = _campaign_id AND l.lore_id = _lore_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM gw.lore_notify(_campaign_id, _lore_id, '{}', false);
  RETURN true;
END;
$$ LANGUAGE PLPGSQL;

/*
 * The lore a member may see, in order, without its text: all of it for the
 * GM (with who it was shown to), what was shown to them for a player.
 * Nothing for one who is not a member.
 */
CREATE OR REPLACE FUNCTION gw.lore_list(
  _campaign_id BIGINT,
  _account_id BIGINT) RETURNS TABLE (
    lore_id INT,
    title TEXT,
    kind TEXT,
    asset_id INT,
    gm_only BOOLEAN,
    revealed_all BOOLEAN,
    revealed_to BIGINT[],
    package_ref TEXT,
    size INT,
    updated TIMESTAMPTZ) AS
$$
  WITH me AS (
    SELECT m.role
    FROM gw.campaign_member m
    WHERE m.campaign_id = _campaign_id AND m.account_id = _account_id)
  SELECT l.lore_id, l.title, l.kind, l.asset_id, l.gm_only, l.revealed_all,
    CASE WHEN me.role = 'gm' THEN
      ARRAY(
        SELECT r.account_id FROM gw.lore_reveal r
        WHERE r.campaign_id = l.campaign_id AND r.lore_id = l.lore_id
        ORDER BY r.account_id)
    END,
    CASE WHEN me.role = 'gm' THEN l.package_ref END,
    coalesce(length(l.body), 0),
    l.updated
  FROM gw.lore l
  CROSS JOIN me
  WHERE l.campaign_id = _campaign_id
    AND (me.role = 'gm' OR l.revealed_all OR EXISTS (
      SELECT 1 FROM gw.lore_reveal r
      WHERE r.campaign_id = l.campaign_id AND r.lore_id = l.lore_id AND r.account_id = _account_id))
  ORDER BY l.position, l.lore_id;
$$ LANGUAGE SQL STABLE;

/* One piece of lore with its text, if the member may see it. */
CREATE OR REPLACE FUNCTION gw.lore_read(
  _campaign_id BIGINT,
  _account_id BIGINT,
  _lore_id INT) RETURNS TABLE (
    lore_id INT,
    title TEXT,
    kind TEXT,
    body TEXT,
    asset_id INT,
    gm_only BOOLEAN) AS
$$
  SELECT l.lore_id, l.title, l.kind, l.body, l.asset_id, l.gm_only
  FROM gw.lore l
  JOIN gw.campaign_member m ON m.campaign_id = l.campaign_id AND m.account_id = _account_id
  WHERE l.campaign_id = _campaign_id AND l.lore_id = _lore_id
    AND (m.role = 'gm' OR l.revealed_all OR EXISTS (
      SELECT 1 FROM gw.lore_reveal r
      WHERE r.campaign_id = l.campaign_id AND r.lore_id = l.lore_id AND r.account_id = _account_id));
$$ LANGUAGE SQL STABLE;
