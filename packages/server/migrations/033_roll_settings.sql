/*
 * Who rolls the dice. Each campaign says, for each kind of roll (saves,
 * attacks and damage, initiative, checks and death saves, spell damage),
 * whether the server rolls, the player rolls, or each player chooses; and,
 * as one switch, whether players may type in their own dice. Each account
 * keeps its own choices, used wherever a campaign leaves them to it.
 *
 * The campaign's old saveRolls becomes its say on saves: 'auto' the server,
 * anything else the player's choice (a player's saves default to pressing
 * Roll, as before).
 */

/* drops data: the saveRolls key of each campaign's settings, carried into its rolls */
UPDATE gw.campaign SET
  settings = (settings - 'saveRolls') || jsonb_build_object(
    'rolls', jsonb_build_object(
      'saves', CASE WHEN settings->>'saveRolls' = 'auto' THEN 'engine' ELSE 'choice' END,
      'attacks', 'choice',
      'initiative', 'choice',
      'checks', 'choice',
      'spellDamage', 'choice'),
    'manualRolls', true)
WHERE NOT settings ? 'rolls';

ALTER TABLE gw.campaign ALTER COLUMN settings SET DEFAULT '{
    "abilityMethods": ["standard-array", "point-buy", "rolled"],
    "startingLevel": 1,
    "approvalRequired": true,
    "allowedSources": ["srd-5.1", "graywatch"],
    "allowCustomBackground": true,
    "levelling": "milestone",
    "hpPerLevel": "average",
    "multiclassing": true,
    "monsterHp": "descriptive",
    "reactionTimeoutSec": 60,
    "rolls": {"saves": "choice", "attacks": "choice", "initiative": "choice", "checks": "choice", "spellDamage": "choice"},
    "manualRolls": true
  }';

/* An account's own choices, by kind of roll; a kind not set takes the default. */
ALTER TABLE gw.account ADD COLUMN roll_prefs JSONB NOT NULL DEFAULT '{}';

/* The account's choices, and the scenes where it plays, to hear of them. */
CREATE OR REPLACE FUNCTION gw.account_set_roll_prefs(
  _account_id BIGINT,
  _roll_prefs JSONB)
RETURNS TABLE (
  campaign_id BIGINT,
  scene_id INT) AS
$$
BEGIN
  UPDATE gw.account a SET
    roll_prefs = _roll_prefs
  WHERE a.account_id = _account_id;

  RETURN QUERY SELECT
    s.campaign_id,
    s.scene_id
  FROM gw.campaign_member m
  JOIN gw.scene s ON s.campaign_id = m.campaign_id
  WHERE m.account_id = _account_id
    AND m.role = 'player'
    AND s.status = 'open'
  ORDER BY s.campaign_id, s.scene_id;
END;
$$ LANGUAGE PLPGSQL;

/* The campaign's say on rolls, and its scenes, to hear of it. */
CREATE OR REPLACE FUNCTION gw.campaign_rolls_set(
  _campaign_id BIGINT,
  _rolls JSONB,
  _manual BOOLEAN)
RETURNS TABLE (
  scene_id INT) AS
$$
BEGIN
  UPDATE gw.campaign c SET
    settings = c.settings || jsonb_build_object('rolls', _rolls, 'manualRolls', _manual)
  WHERE c.campaign_id = _campaign_id;

  RETURN QUERY SELECT
    s.scene_id
  FROM gw.scene s
  WHERE s.campaign_id = _campaign_id
    AND s.status = 'open'
  ORDER BY s.scene_id;
END;
$$ LANGUAGE PLPGSQL;
