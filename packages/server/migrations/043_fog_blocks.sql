/*
 * The fog of war's revealed cells, in blocks (see the engine's fog.ts): the
 * map cut into 40 ft squares, a row per block that has a revealed cell,
 * its bits as stored (50 32-bit words, little-endian) and the scene version
 * that last wrote it. A move writes only the blocks it changed; a browser
 * that holds the fog up to some version asks only for blocks newer than
 * that. The snapshot keeps the fog's settings, not its cells.
 *
 * gw.scene_save takes the changed blocks inside the snapshot it is given
 * (fog.write: {reset, blocks: [[block, base64], ...]}), writes them and
 * stores the snapshot without them; the functions that read a snapshot for
 * the server give it back with fog.blocks: [[block, version, base64], ...].
 */

CREATE TABLE gw.scene_fog (
  campaign_id BIGINT,
  scene_id INT,
  block INT,
  version INT NOT NULL,
  bits BYTEA NOT NULL,
  PRIMARY KEY (campaign_id, scene_id, block),
  FOREIGN KEY (campaign_id, scene_id) REFERENCES gw.scene ON DELETE CASCADE,
  CONSTRAINT scene_fog_block CHECK (block >= 0),
  CONSTRAINT scene_fog_bits CHECK (length(bits) = 200)
);

/* A scene's snapshot with its fog's blocks put in (as read; NULL stays NULL). */
CREATE OR REPLACE FUNCTION gw.scene_with_fog(
  _state JSONB,
  _campaign_id BIGINT,
  _scene_id INT) RETURNS JSONB AS
$$
  SELECT CASE
    WHEN _state->'fog' IS NULL OR jsonb_typeof(_state->'fog') <> 'object' THEN _state
    ELSE jsonb_set(_state, '{fog,blocks}', (
      SELECT coalesce(
        jsonb_agg(jsonb_build_array(f.block, f.version, translate(encode(f.bits, 'base64'), E'\n', '')) ORDER BY f.block),
        '[]')
      FROM gw.scene_fog f
      WHERE f.campaign_id = _campaign_id AND f.scene_id = _scene_id))
  END;
$$ LANGUAGE SQL STABLE;

/* Locks a scene for a command and returns its snapshot (NULL while new), with its fog. */
CREATE OR REPLACE FUNCTION gw.scene_lock(
  _campaign_id BIGINT,
  _scene_id INT) RETURNS TABLE (
    state JSONB,
    last_seq INT) AS
$$
  SELECT gw.scene_with_fog(s.state, s.campaign_id, s.scene_id), s.last_seq
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id AND s.scene_id = _scene_id
  FOR UPDATE;
$$ LANGUAGE SQL;

/* Saves a scene's snapshot after a command (and its fog's changed blocks). */
CREATE OR REPLACE FUNCTION gw.scene_save(
  _campaign_id BIGINT,
  _scene_id INT,
  _state JSONB,
  _tokens JSONB,
  _engine_version TEXT) RETURNS VOID AS
$$
BEGIN
  /* The fog's changed blocks go to their table; the snapshot keeps the rest of the fog. */
  IF _state->'fog' ? 'write' THEN
    IF coalesce((_state->'fog'->'write'->>'reset')::BOOLEAN, FALSE) THEN
      DELETE FROM gw.scene_fog
      WHERE campaign_id = _campaign_id AND scene_id = _scene_id;
    END IF;

    INSERT INTO gw.scene_fog (campaign_id, scene_id, block, version, bits)
    SELECT
      _campaign_id,
      _scene_id,
      (b->>0)::INT,
      (_state->>'version')::INT,
      decode(b->>1, 'base64')
    FROM jsonb_array_elements(_state->'fog'->'write'->'blocks') b
    ON CONFLICT (campaign_id, scene_id, block) DO UPDATE SET
      version = excluded.version,
      bits = excluded.bits;

    _state := _state #- '{fog,write}';
  END IF;

  UPDATE gw.scene SET
    state = _state,
    last_seq = (_state->>'version')::INT,
    status = _state->>'status',
    mode = _state->>'mode',
    locked = (_state->>'locked')::BOOLEAN,
    round = coalesce((_state->'combat'->>'round')::INT, 0),
    clock = (_state->>'clock')::BIGINT,
    name = coalesce(nullif(_state->>'name', ''), 'Scene'),
    engine_version = _engine_version,
    updated = now()
  WHERE campaign_id = _campaign_id AND scene_id = _scene_id;

  UPDATE gw.campaign SET
    clock = (_state->>'clock')::BIGINT
  WHERE
    campaign_id = _campaign_id
    AND clock < (_state->>'clock')::BIGINT;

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

/* A scene as the server judges intents on it, with its fog (see 018). */
CREATE OR REPLACE FUNCTION gw.scene_world(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT) RETURNS JSONB AS
$$
  SELECT jsonb_build_object(
    'role', gw.member_role(_campaign_id, _account_id),
    'state', gw.scene_with_fog(s.state, s.campaign_id, s.scene_id),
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

/* A scene as its page reads it, with its fog (see 026). */
CREATE OR REPLACE FUNCTION gw.scene_read(
  _campaign_id BIGINT,
  _scene_id INT,
  _account_id BIGINT) RETURNS TABLE (
    role TEXT,
    is_open BOOLEAN,
    current INT,
    state JSONB,
    characters JSONB,
    members JSONB,
    discord_chat BOOLEAN) AS
$$
  SELECT
    gw.member_role(c.campaign_id, _account_id)::TEXT,
    c.is_open,
    gw.campaign_current(c.campaign_id),
    gw.scene_with_fog(s.state, s.campaign_id, s.scene_id),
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
