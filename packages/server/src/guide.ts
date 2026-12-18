/*
 * A campaign's guide for its GM (engine CampaignGuide), kept whole in
 * gw.campaign_guide: read for the campaign page and the GM HUD, written
 * whole when the GM changes it, and filled in by built-in campaigns.
 */
import { cleanGuide, emptyGuide, mergeGuide, type CampaignGuide } from '@graywatch/engine';
import type pg from 'pg';

type Db = Pick<pg.Pool, 'query'>;

/** The campaign's guide; an empty one if it has none yet. */
export async function readGuide(db: Db, campaignId: number): Promise<CampaignGuide> {
  const r = await db.query<{ guide: unknown }>('SELECT g.guide FROM gw.campaign_guide g WHERE g.campaign_id = $1', [campaignId]);
  if (!r.rows[0]) return emptyGuide();
  try {
    return cleanGuide(r.rows[0].guide);
  } catch {
    return emptyGuide();
  }
}

/** Keeps the guide as sent, checked (GuideError: what is wrong); returns it as kept. */
export async function putGuide(db: Db, campaignId: number, input: unknown): Promise<CampaignGuide> {
  const guide = cleanGuide(input);
  await db.query('SELECT gw.campaign_guide_put($1, $2)', [campaignId, JSON.stringify(guide)]);
  return guide;
}

/** Adds a built-in campaign's guide entries the campaign does not have yet (by id): the GM's own changes stay. */
export async function addGuide(db: Db, campaignId: number, more: unknown): Promise<void> {
  if (!more) return;
  const merged = mergeGuide(await readGuide(db, campaignId), cleanGuide(more));
  await db.query('SELECT gw.campaign_guide_put($1, $2)', [campaignId, JSON.stringify(merged)]);
}
