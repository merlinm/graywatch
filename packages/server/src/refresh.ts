/*
 * Brings each finished character's sheet up to the rules as they now read.
 * A sheet is stored as derived when its build last changed, so a change to
 * the rules (what a weapon in hand allows, say) would wait for the next
 * change to the character. At start the server derives every sheet afresh
 * and, where it differs, records a character.refresh by the owner.
 */

import { deepEqual, deriveSheet, type CharacterState } from '@graywatch/engine';
import type pg from 'pg';
import { openSession, submitCharacterIntent } from './store';

/** The sheets refreshed. */
export async function refreshSheets(pool: pg.Pool): Promise<number> {
  const rows = (
    await pool.query<{ character_id: number; account_id: number; state: CharacterState | null }>(
      `SELECT c.character_id, c.account_id, c.state
         FROM gw.character AS c
        WHERE c.status = 'active'
        ORDER BY c.character_id`,
    )
  ).rows;
  const sessions = new Map<number, { sessionId: number; next: number }>();
  let refreshed = 0;
  for (const row of rows) {
    const s = row.state;
    if (!s?.sheet) continue;
    const fresh = deriveSheet(s.build, { rolled: s.rolled, levels: s.levels });
    if (fresh.errors.length || deepEqual(JSON.parse(JSON.stringify(fresh.sheet)), s.sheet)) continue;
    const accountId = Number(row.account_id);
    let session = sessions.get(accountId);
    if (!session) {
      session = { sessionId: await openSession(pool, accountId), next: 0 };
      sessions.set(accountId, session);
    }
    const r = await submitCharacterIntent(pool, {
      accountId,
      sessionId: session.sessionId,
      intentNo: ++session.next,
      characterId: Number(row.character_id),
      intent: { type: 'character.refresh' },
    });
    if (r.ok) refreshed++;
  }
  return refreshed;
}
