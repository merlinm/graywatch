/*
 * Deleting a campaign, from its page or the home page: the GM types its name
 * to confirm. It goes for good (its maps, tokens, lore and log); characters
 * in it go back to their owners.
 */

import { session } from '../api';

/** Asks, then deletes: true if deleted, false if the GM backed out; throws when the name did not match or the server refused. */
export async function deleteCampaign(accountId: number, c: { campaignId: number; name: string }): Promise<boolean> {
  const typed = prompt(
    `This deletes “${c.name}” for good: its maps, tokens, lore and log. Characters in it go back to their owners. It cannot be undone.\n\nType the campaign's name to delete it:`,
  );
  if (typed === null) return false;
  if (typed.trim() !== c.name.trim()) throw new Error('The name did not match: nothing was deleted.');
  const r = await session.submit(accountId, { campaignId: c.campaignId, deleteCampaign: true }, { type: 'campaign.delete' });
  if (!r.ok) throw new Error(r.message);
  return true;
}
