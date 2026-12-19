/*
 * A scene's state is stored as json, not jsonb.
 *
 * It is written whole with each intent and read whole when a scene is
 * held or shown; nothing in the database looks inside it. As json it is
 * not parsed on the way in nor rebuilt on the way out, and it is stored
 * smaller (its text compresses better than jsonb's binary form).
 *
 * So what gw.scene_save needs from it comes beside it, in a small head
 * (version, status, mode, locked, round, clock, name, and the fog blocks
 * the intent changed); the fog's blocks are read back in their own
 * column; and a scene's characters are found from its tokens' table.
 */

/* drops data: none of its content; a type change, jsonb to json, keeps every value, only the stored form changes. */
ALTER TABLE gw.scene ALTER COLUMN state TYPE JSON USING state::JSON;

DROP FUNCTION gw.scene_apply(JSONB);
DROP FUNCTION gw.scene_commit(BIGINT, INT, BIGINT, INT, BIGINT, INT, JSONB, JSONB, TEXT, JSONB, JSONB, JSONB);
DROP FUNCTION gw.scene_open(BIGINT, INT, BIGINT, INT, BIGINT, INT);
DROP FUNCTION gw.scene_lock(BIGINT, INT);
DROP FUNCTION gw.scene_read(BIGINT, INT, BIGINT);
DROP FUNCTION gw.scene_save(BIGINT, INT, JSONB, JSONB, TEXT);
DROP FUNCTION gw.scene_world(BIGINT, INT, BIGINT);
DROP FUNCTION gw.scene_with_fog(JSONB, BIGINT, INT);

/* A scene's fog blocks, as [block, version, base64 of its bits], in block order. */
CREATE FUNCTION gw.scene_fog_blocks(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS JSONB AS
$$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_array(
        f.block,
        f.version,
        translate(encode(f.bits, 'base64'), E'\n', ''))
      ORDER BY f.block),
    '[]')
  FROM gw.scene_fog f
  WHERE f.campaign_id = _campaign_id AND f.scene_id = _scene_id;
$$ LANGUAGE SQL STABLE;

/*
 * Stores a scene's state as it is, and what its head says: the scene's
 * columns, the campaign's clock, the fog blocks the intent changed (all
 * cleared first on a reset); and its tokens' rows.
 */
CREATE FUNCTION gw.scene_save(
  _campaign_id BIGINT,
  _scene_id INT,
  _state JSON,
  _head JSONB,
  _tokens JSONB,
  _engine_version TEXT) RETURNS VOID AS
$$
BEGIN
  IF _head ? 'fog' THEN
    IF coalesce((_head->'fog'->>'reset')::BOOLEAN, FALSE) THEN
      DELETE FROM gw.scene_fog
      WHERE campaign_id = _campaign_id AND scene_id = _scene_id;
    END IF;

    INSERT INTO gw.scene_fog (campaign_id, scene_id, block, version, bits)
    SELECT
      _campaign_id,
      _scene_id,
      (b->>0)::INT,
      (_head->>'version')::INT,
      decode(b->>1, 'base64')
    FROM jsonb_array_elements(_head->'fog'->'blocks') b
    ON CONFLICT (campaign_id, scene_id, block) DO UPDATE SET
      version = excluded.version,
      bits = excluded.bits;
  END IF;

  UPDATE gw.scene SET
    state = _state,
    last_seq = (_head->>'version')::INT,
    status = _head->>'status',
    mode = _head->>'mode',
    locked = (_head->>'locked')::BOOLEAN,
    round = coalesce((_head->>'round')::INT, 0),
    clock = (_head->>'clock')::BIGINT,
    name = coalesce(nullif(_head->>'name', ''), 'Scene'),
    engine_version = _engine_version,
    updated = now()
  WHERE campaign_id = _campaign_id AND scene_id = _scene_id;

  UPDATE gw.campaign SET
    clock = (_head->>'clock')::BIGINT
  WHERE
    campaign_id = _campaign_id
    AND clock < (_head->>'clock')::BIGINT;

  /* Small per scene, so rewrite it whole. */
  DELETE FROM gw.scene_token
  WHERE campaign_id = _campaign_id AND scene_id = _scene_id;

  INSERT INTO gw.scene_token (
    campaign_id,
    scene_id,
    token_id,
    kind,
    character_id,
    name,
    x,
    y,
    side,
    hidden,
    hp,
    max_hp,
    initiative,
    in_combat,
    is_dead)
  SELECT
    _campaign_id,
    _scene_id,
    t.token_id,
    t.kind,
    t.character_id,
    t.name,
    t.x,
    t.y,
    t.side,
    t.hidden,
    t.hp,
    t.max_hp,
    t.initiative,
    t.in_combat,
    t.is_dead
  FROM jsonb_to_recordset(_tokens) AS t (
    token_id TEXT,
    kind TEXT,
    character_id BIGINT,
    name TEXT,
    x INT,
    y INT,
    side TEXT,
    hidden BOOLEAN,
    hp INT,
    max_hp INT,
    initiative INT,
    in_combat BOOLEAN,
    is_dead BOOLEAN);
END;
$$ LANGUAGE PLPGSQL;

CREATE FUNCTION gw.scene_commit(
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT,
  _campaign_id BIGINT,
  _scene_id INT,
  _intent JSONB,
  _events JSONB,
  _engine_version TEXT,
  _state JSON,
  _head JSONB,
  _tokens JSONB,
  _characters JSONB)
RETURNS TABLE (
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
    _campaign_id, _scene_id, _state, _head, _tokens, _engine_version);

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

/* An intent on a held scene, in one round trip; the state comes apart from the rest, as json. */
CREATE FUNCTION gw.scene_apply(
  _a JSONB,
  _state JSON) RETURNS JSONB AS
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
        _a->>'engine_version', _state, _a->'head', _a->'tokens',
        coalesce(_a->'characters', '[]')) e));
END;
$$ LANGUAGE PLPGSQL;

CREATE FUNCTION gw.scene_lock(
  _campaign_id BIGINT,
  _scene_id INT)
RETURNS TABLE (
  state JSON,
  fog JSONB,
  last_seq INT) AS
$$
  SELECT
    s.state,
    gw.scene_fog_blocks(s.campaign_id, s.scene_id),
    s.last_seq
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id
  FOR UPDATE;
$$ LANGUAGE SQL;

CREATE FUNCTION gw.scene_open(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT,
  _session_id INT,
  _intent_no BIGINT,
  _step INT)
RETURNS TABLE (
  state JSON,
  fog JSONB,
  last_seq INT,
  role TEXT,
  is_open BOOLEAN,
  current INT,
  prior JSONB) AS
$$
  SELECT
    l.state,
    l.fog,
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

/* The characters standing on a scene, by its tokens' rows. */
CREATE FUNCTION gw.scene_character_ids(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS BIGINT[] AS
$$
  SELECT coalesce(array_agg(t.character_id ORDER BY t.character_id), '{}')
  FROM gw.scene_token t
  WHERE
    t.campaign_id = _campaign_id
    AND t.scene_id = _scene_id
    AND t.kind = 'character'
    AND t.character_id IS NOT NULL;
$$ LANGUAGE SQL STABLE;

CREATE FUNCTION gw.scene_read(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT)
RETURNS TABLE (
  role TEXT,
  is_open BOOLEAN,
  current INT,
  state JSON,
  fog JSONB,
  characters JSONB,
  members JSONB,
  discord_chat BOOLEAN) AS
$$
  SELECT
    gw.member_role(c.campaign_id, _account_id)::TEXT,
    c.is_open,
    gw.campaign_current(c.campaign_id),
    s.state,
    CASE WHEN s.state IS NOT NULL THEN gw.scene_fog_blocks(s.campaign_id, s.scene_id) END,
    (
      SELECT coalesce(jsonb_object_agg(h.character_id::TEXT, h.state), '{}')
      FROM gw.character h
      WHERE
        h.state IS NOT NULL
        AND h.character_id = ANY(gw.scene_character_ids(s.campaign_id, s.scene_id))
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
    ),
    EXISTS (
      SELECT 1
      FROM gw.campaign_discord d
      WHERE
        d.campaign_id = c.campaign_id
        AND d.active
        AND 'chat' = ANY(d.sends))
  FROM gw.campaign c
  LEFT JOIN gw.scene s
    ON s.campaign_id = c.campaign_id AND s.scene_id = _scene_id
  WHERE c.campaign_id = _campaign_id;
$$ LANGUAGE SQL STABLE;

/* A scene to hold: its state (as stored, json), fog blocks, version, birth and characters. */
CREATE FUNCTION gw.scene_world(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT) RETURNS JSON AS
$$
  SELECT json_build_object(
    'role', gw.member_role(_campaign_id, _account_id),
    'state', s.state,
    'fog', gw.scene_fog_blocks(s.campaign_id, s.scene_id),
    'seq', s.last_seq,
    'born', gw.born(s.created),
    'characters', gw.character_snapshots(gw.scene_character_ids(s.campaign_id, s.scene_id)))
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id;
$$ LANGUAGE SQL STABLE;
