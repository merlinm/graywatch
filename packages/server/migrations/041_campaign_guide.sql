/*
 * A campaign's guide for its GM (engine CampaignGuide): the places worth a
 * look on its maps, what is coming, its people and its puzzles. One per
 * campaign, kept whole: the GM's page sends it back whole when it changes.
 */
CREATE TABLE gw.campaign_guide (
  campaign_id BIGINT PRIMARY KEY REFERENCES gw.campaign ON DELETE CASCADE,
  guide JSONB NOT NULL,
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT campaign_guide_object CHECK (jsonb_typeof(guide) = 'object')
);

/* Keeps the campaign's guide, in place of what it had. */
CREATE OR REPLACE FUNCTION gw.campaign_guide_put(
  _campaign_id BIGINT,
  _guide JSONB) RETURNS VOID AS
$$
  INSERT INTO gw.campaign_guide AS g (campaign_id, guide)
  VALUES (_campaign_id, _guide)
  ON CONFLICT (campaign_id) DO UPDATE SET
    guide = excluded.guide,
    updated = now();
$$ LANGUAGE SQL;
