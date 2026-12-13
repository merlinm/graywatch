/*
 * An intent on a scene in one round trip.
 *
 * The server keeps each scene it serves in memory (the scene's snapshot, the
 * characters on it, each actor's role) and judges an intent against that
 * copy. gw.scene_apply then does everything else in one call: the door
 * (whether players may be on that map), the replay of an intent seen
 * before, a check that the copy is still the database's (sequence numbers,
 * and each row's birth, so a scene or character made again under the same
 * id is not taken for the old one), and the commit or the refusal. A stale
 * copy changes nothing: the server reads the scene again (gw.scene_world)
 * and judges the intent anew.
 */

/* A row's birth, exact to the microsecond, as a number a client can hold and send back. */
CREATE OR REPLACE FUNCTION gw.born(
  _created TIMESTAMPTZ) RETURNS BIGINT AS
$$
  SELECT (extract(EPOCH FROM _created) * 1000000)::BIGINT;
$$ LANGUAGE SQL IMMUTABLE;

/* Characters' snapshots, by id: {state, seq, born}; those without a snapshot left out. */
CREATE OR REPLACE FUNCTION gw.character_snapshots(
  _character_ids BIGINT[]) RETURNS JSONB AS
$$
  SELECT coalesce(
    jsonb_object_agg(
      c.character_id::TEXT,
      jsonb_build_object(
        'state', c.state,
        'seq', c.last_seq,
        'born', gw.born(c.created))),
    '{}')
  FROM gw.character c
  WHERE c.character_id = ANY(_character_ids) AND c.state IS NOT NULL;
$$ LANGUAGE SQL STABLE;

/*
 * A scene as the server judges intents on it: its snapshot, sequence number
 * and birth, the reader's role in the campaign, and the characters with
 * tokens on it (gw.character_snapshots). NULL when there is no such scene.
 */
CREATE OR REPLACE FUNCTION gw.scene_world(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT) RETURNS JSONB AS
$$
  SELECT jsonb_build_object(
    'role', gw.member_role(_campaign_id, _account_id),
    'state', s.state,
    'seq', s.last_seq,
    'born', gw.born(s.created),
    'characters', gw.character_snapshots(ARRAY(
      SELECT t.key::BIGINT
      FROM jsonb_each(s.state->'tokens') t
      WHERE
        t.value->>'kind' = 'character'
        AND t.key ~ '^[1-9][0-9]{0,14}$')))
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id;
$$ LANGUAGE SQL STABLE;

/*
 * Applies an intent judged on a held copy of a scene, in one call:
 *
 *   {account_id, session_id, intent_no, campaign_id, scene_id, intent,
 *    gate, role, seq, born, held: {<character_id>: {seq, born}},
 *    and either refuse: {code, message}
 *    or events, engine_version, state, tokens, characters}
 *
 * In order: with gate, players only on the map the GM has open, and none
 * while the campaign is closed ('denied', with an HTTP status); an intent
 * seen before ('prior', with gw.intent_prior's row); the copy checked under
 * lock: the scene, the role it was judged with, and every character it
 * held ('stale'); then the refusal recorded ('refused') or the events,
 * scene and characters committed ('committed', with the stored events).
 */
CREATE OR REPLACE FUNCTION gw.scene_apply(
  _a JSONB) RETURNS JSONB AS
$$
DECLARE
  _campaign_id BIGINT := (_a->>'campaign_id')::BIGINT;
  _scene_id INT := (_a->>'scene_id')::INT;
  _account_id BIGINT := (_a->>'account_id')::BIGINT;
  _session_id INT := (_a->>'session_id')::INT;
  _intent_no BIGINT := (_a->>'intent_no')::BIGINT;
  _held JSONB := coalesce(_a->'held', '{}');
  _role TEXT;
  _open BOOLEAN;
  _current INT;
  _prior JSONB;
  _s gw.scene;
  _n INT;
BEGIN
  SELECT
    gw.member_role(c.campaign_id, _account_id),
    c.is_open,
    gw.campaign_current(c.campaign_id)
  INTO _role, _open, _current
  FROM gw.campaign c
  WHERE c.campaign_id = _campaign_id;

  IF coalesce((_a->>'gate')::BOOLEAN, FALSE) THEN
    IF _role IS NULL THEN
      RETURN jsonb_build_object(
        'outcome', 'denied', 'status', 404,
        'code', 'not_found', 'message', 'no such campaign');
    END IF;
    IF _role <> 'gm' AND NOT _open THEN
      RETURN jsonb_build_object(
        'outcome', 'denied', 'status', 403, 'code', 'closed',
        'message', 'the GM has not opened the campaign to players');
    END IF;
    IF _role <> 'gm' AND _current IS DISTINCT FROM _scene_id THEN
      RETURN jsonb_build_object(
        'outcome', 'denied', 'status', 403, 'code', 'forbidden',
        'message', 'the GM has not opened this map to players');
    END IF;
  END IF;

  SELECT to_jsonb(p) INTO _prior
  FROM gw.intent_prior(_account_id, _session_id, _intent_no, 0) p;

  IF _prior IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'prior', 'prior', _prior);
  END IF;

  SELECT * INTO _s
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id
  FOR UPDATE;

  IF
    NOT FOUND
    OR _s.last_seq <> (_a->>'seq')::INT
    OR gw.born(_s.created) <> (_a->>'born')::BIGINT
    OR _role IS DISTINCT FROM _a->>'role'
  THEN
    RETURN jsonb_build_object('outcome', 'stale');
  END IF;

  /* The characters it held, locked in id order, each as it was. */
  SELECT count(*) INTO _n
  FROM (
    SELECT c.character_id, c.last_seq, c.created
    FROM gw.character c
    WHERE c.character_id IN (
      SELECT k::BIGINT FROM jsonb_object_keys(_held) k)
    ORDER BY c.character_id
    FOR UPDATE) l
  WHERE
    l.last_seq = (_held->(l.character_id::TEXT)->>'seq')::INT
    AND gw.born(l.created) = (_held->(l.character_id::TEXT)->>'born')::BIGINT;

  IF _n <> (SELECT count(*) FROM jsonb_object_keys(_held)) THEN
    RETURN jsonb_build_object('outcome', 'stale');
  END IF;

  IF _a ? 'refuse' THEN
    PERFORM gw.intent_refuse(
      _account_id, _session_id, _intent_no, 0,
      _campaign_id, _scene_id, NULL, _a->'intent',
      _a->'refuse'->>'code', _a->'refuse'->>'message');
    RETURN jsonb_build_object('outcome', 'refused');
  END IF;

  RETURN jsonb_build_object(
    'outcome', 'committed',
    'events', (
      SELECT coalesce(
        jsonb_agg(
          jsonb_build_object(
            'stream', e.stream,
            'streamId', e.stream_id,
            'seq', e.seq,
            'gpos', e.gpos,
            'type', e.event_type,
            'payload', e.payload)
          ORDER BY e.gpos),
        '[]')
      FROM gw.scene_commit(
        _account_id, _session_id, _intent_no, 0,
        _campaign_id, _scene_id, _a->'intent', _a->'events',
        _a->>'engine_version', _a->'state', _a->'tokens',
        coalesce(_a->'characters', '[]')) e));
END;
$$ LANGUAGE PLPGSQL;
