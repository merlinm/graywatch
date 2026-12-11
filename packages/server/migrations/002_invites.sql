/*
 * Joining campaigns by invite link, and campaign-rule warnings kept with a
 * character's request to join. Campaign rules are advisory: a character
 * that does not fit them may still join, and the GM sees why it does not.
 */

/* The campaign's current invite code; NULL when invites are off. */
ALTER TABLE gw.campaign ADD COLUMN invite_code TEXT UNIQUE;

/* What did not fit the campaign's rules when the character asked to join. */
ALTER TABLE gw.campaign_character
  ADD COLUMN warnings JSONB NOT NULL DEFAULT '[]';

CREATE OR REPLACE FUNCTION gw.campaign_invite_set(
  _campaign_id BIGINT,
  _code TEXT) RETURNS VOID AS
$$
  UPDATE gw.campaign SET
    invite_code = _code
  WHERE campaign_id = _campaign_id;
$$ LANGUAGE SQL;

/*
 * Joins the campaign behind an invite code as a player. Someone already in
 * the campaign keeps their role. Returns NULL for a code that is not live.
 */
CREATE OR REPLACE FUNCTION gw.invite_accept(
  _code TEXT,
  _account_id BIGINT,
  campaign_id OUT BIGINT) AS
$$
BEGIN
  SELECT c.campaign_id INTO campaign_id
  FROM gw.campaign c
  WHERE c.invite_code = _code;

  IF campaign_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO gw.campaign_member (campaign_id, account_id, role)
  VALUES (invite_accept.campaign_id, _account_id, 'player')
  ON CONFLICT ON CONSTRAINT campaign_member_pkey DO NOTHING;
END;
$$ LANGUAGE PLPGSQL;

CREATE OR REPLACE FUNCTION gw.character_save(
  _character_id BIGINT,
  _state JSONB,
  _preview JSONB,
  _events JSONB,
  _engine_version TEXT) RETURNS VOID AS
$$
DECLARE
  _e JSONB;
  _scene TEXT := _state->>'sceneId';
BEGIN
  UPDATE gw.character SET
    state = _state,
    last_seq = (_state->>'version')::INT,
    name = coalesce(
      _state->'sheet'->>'name',
      _state->'build'->'details'->>'name',
      ''),
    status = _state->>'status',
    level = greatest(jsonb_array_length(_state->'levels'), 1),
    build = _state->'build',
    sheet = nullif(_state->'sheet', 'null'),
    preview = _preview,
    campaign_id = nullif(split_part(_scene, '.', 1), '')::BIGINT,
    scene_id = nullif(split_part(_scene, '.', 2), '')::INT,
    hp = (_state->'live'->>'hp')::INT,
    max_hp = (_state->'sheet'->>'maxHp')::INT,
    engine_version = _engine_version,
    updated = now()
  WHERE character_id = _character_id;

  FOR _e IN SELECT x FROM jsonb_array_elements(_events) x LOOP
    CASE _e->>'type'
      WHEN 'character.attached' THEN
        INSERT INTO gw.campaign_character
          (campaign_id, character_id, status, warnings)
        VALUES (
          (_e->>'campaignId')::BIGINT,
          _character_id,
          _e->>'status',
          coalesce(_e->'warnings', '[]'));
      WHEN 'character.approved' THEN
        UPDATE gw.campaign_character SET
          status = 'approved'
        WHERE
          character_id = _character_id
          AND campaign_id = (_e->>'campaignId')::BIGINT
          AND status = 'pending';
      WHEN 'character.detached' THEN
        UPDATE gw.campaign_character SET
          status = 'left',
          departed = now()
        WHERE
          character_id = _character_id
          AND status IN ('pending', 'approved');
      ELSE
        NULL;
    END CASE;
  END LOOP;
END;
$$ LANGUAGE PLPGSQL;
