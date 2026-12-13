/*
 * Fewer round trips per intent and per scene read.
 *
 * The database may be across a network (Cloud SQL), where each statement
 * costs a round trip of tens of milliseconds: an intent on a scene made ten
 * or more, one after another. These functions do in one call what took
 * several: opening a scene for an intent (lock, replay check, role, whether
 * players may be there), committing it (events, scene, characters), and
 * reading a scene with everything its page shows.
 */

/*
 * Locks a scene for an intent and returns what the intent is judged on:
 * the scene's snapshot, the actor's role in the campaign, whether the
 * campaign is open to players and the map they are on, and the outcome of
 * this intent if it was seen before (as gw.intent_prior's row, in JSON).
 * No row when there is no such scene.
 */
CREATE OR REPLACE FUNCTION gw.scene_open(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT) RETURNS TABLE (
    state JSONB,
    last_seq INT,
    role TEXT,
    is_open BOOLEAN,
    current INT,
    prior JSONB) AS
$$
  SELECT
    l.state,
    l.last_seq,
    gw.member_role(_campaign_id, _account_id)::TEXT,
    c.is_open,
    gw.campaign_current(_campaign_id),
    (
      SELECT to_jsonb(p)
      FROM gw.intent_prior(_account_id, _session_id, _intent_no, _step) p
    )
  FROM gw.scene_lock(_campaign_id, _scene_id) l
  JOIN gw.campaign c ON c.campaign_id = _campaign_id;
$$ LANGUAGE SQL;

/*
 * Commits an accepted intent on a scene: records it with its events
 * (gw.intent_commit), saves the scene's new snapshot and tokens
 * (gw.scene_save) and each character it changed (gw.character_save; each
 * element of _characters is {id, state, preview, events}). Returns the
 * stored events, as gw.intent_commit does.
 */
CREATE OR REPLACE FUNCTION gw.scene_commit(
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT,
  _campaign_id BIGINT,
  _scene_id INT,
  _intent JSONB,
  _events JSONB,
  _engine_version TEXT,
  _state JSONB,
  _tokens JSONB,
  _characters JSONB) RETURNS TABLE (
    stream TEXT,
    stream_id TEXT,
    seq INT,
    gpos BIGINT,
    event_type TEXT,
    payload JSONB) AS
$$
DECLARE
  _c JSONB;
BEGIN
  RETURN QUERY
  SELECT *
  FROM gw.intent_commit(
    _account_id, _session_id, _intent_no, _step,
    _campaign_id, _scene_id, NULL, _intent, _events, _engine_version);

  PERFORM gw.scene_save(
    _campaign_id, _scene_id, _state, _tokens, _engine_version);

  FOR _c IN SELECT x FROM jsonb_array_elements(_characters) x LOOP
    PERFORM gw.character_save(
      (_c->>'id')::BIGINT,
      _c->'state',
      nullif(_c->'preview', 'null'),
      _c->'events',
      _engine_version);
  END LOOP;
END;
$$ LANGUAGE PLPGSQL;

/*
 * A scene as its page shows it, with who may see it: the reader's role in
 * the campaign, whether the campaign is open to players and the map they
 * are on, the scene's snapshot (NULL when there is no such scene), the
 * characters with tokens on it (by id), and the campaign's members. No row
 * when there is no such campaign.
 */
CREATE OR REPLACE FUNCTION gw.scene_read(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT) RETURNS TABLE (
    role TEXT,
    is_open BOOLEAN,
    current INT,
    state JSONB,
    characters JSONB,
    members JSONB) AS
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
    )
  FROM gw.campaign c
  LEFT JOIN gw.scene s
    ON s.campaign_id = c.campaign_id AND s.scene_id = _scene_id
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL STABLE;
