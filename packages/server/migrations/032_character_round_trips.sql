/*
 * A character's intent in two round trips and no explicit transaction: one
 * to read it (the character, any earlier outcome of the intent, its
 * campaign's rules and the actor's role there), one to commit it (the
 * intent with its events, and the character's new snapshot), which holds
 * only if the character is still as it was read. Nothing is locked between
 * the two: a character changed in between is a serialization failure
 * (40001), and the intent is judged again on what it now is.
 */

/*
 * Reads a character for an intent: its snapshot and version; the earlier
 * outcome of this intent, if any (as gw.intent_prior gives it); and the
 * campaign's settings and the actor's role in it. The campaign is the one
 * named (joining one), else the one the character is in. No row when there
 * is no such character.
 */
CREATE OR REPLACE FUNCTION gw.character_open(
  _character_id BIGINT,
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT,
  _campaign_id BIGINT) RETURNS TABLE (
    state JSONB,
    last_seq INT,
    prior JSONB,
    settings JSONB,
    role TEXT) AS
$$
  SELECT
    ch.state,
    ch.last_seq,
    (
      SELECT to_jsonb(p)
      FROM gw.intent_prior(_account_id, _session_id, _intent_no, _step) p
    ),
    c.settings,
    CASE WHEN c.campaign_id IS NOT NULL THEN gw.member_role(c.campaign_id, _account_id)::TEXT END
  FROM gw.character ch
  LEFT JOIN gw.campaign c ON
    c.campaign_id = coalesce(
      _campaign_id,
      CASE WHEN ch.state->'campaign'->>'id' ~ '^[0-9]{1,18}$' THEN (ch.state->'campaign'->>'id')::BIGINT END)
  WHERE ch.character_id = _character_id;
$$ LANGUAGE SQL;

/*
 * Commits an accepted intent on a character, if the character is still at
 * the version it was judged on (_last_seq; else a serialization failure,
 * 40001): records the intent with its events (gw.intent_commit) and saves
 * the character's new snapshot (gw.character_save). Returns the stored
 * events, as gw.intent_commit does.
 */
CREATE OR REPLACE FUNCTION gw.character_commit(
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT,
  _character_id BIGINT,
  _last_seq INT,
  _intent JSONB,
  _events JSONB,
  _engine_version TEXT,
  _state JSONB,
  _preview JSONB,
  _character_events JSONB) RETURNS TABLE (
    stream TEXT,
    stream_id TEXT,
    seq INT,
    gpos BIGINT,
    event_type TEXT,
    payload JSONB) AS
$$
BEGIN
  PERFORM 1
  FROM gw.character c
  WHERE
    c.character_id = _character_id
    AND c.last_seq = _last_seq
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'character % changed while the intent was judged', _character_id
      USING ERRCODE = '40001';
  END IF;

  RETURN QUERY
  SELECT *
  FROM gw.intent_commit(
    _account_id, _session_id, _intent_no, _step,
    NULL, NULL, _character_id, _intent, _events, _engine_version);

  PERFORM gw.character_save(
    _character_id, _state, _preview, _character_events, _engine_version);
END;
$$ LANGUAGE PLPGSQL;
