/* The demo seed, and bringing a demo seeded before the second map up to date. */

import { mapFromRows } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CRYPT, OSSUARY } from '../src/demoMaps';
import { seedDemo, topUpDemo } from '../src/seed';
import { createAccount, createCampaign, createScene, openSession } from '../src/store';
import { newPool, resetDb } from './db';

const pool = newPool();
beforeAll(() => resetDb(pool));
afterAll(() => pool.end());

const maps = async () =>
  (await pool.query<{ name: string; background: string | null }>(`SELECT name, state->>'background' AS background FROM gw.scene ORDER BY scene_id`)).rows;

describe('demo seed', () => {
  it('tops up an old demo (one map, no picture) once, and leaves a new one alone', async () => {
    /* The demo as seeded before: the crypt hall only, with no picture. */
    const accountId = await createAccount(pool, 'Morgan');
    const sessionId = await openSession(pool, accountId);
    const campaignId = await createCampaign(pool, accountId, 'The Sunken Crypt');
    await createScene(pool, { accountId, sessionId, intentNo: 1, campaignId, name: CRYPT.name, map: mapFromRows(CRYPT.rows, { scale: 5 }) });

    expect(await seedDemo(pool)).toBe(false);
    expect(await topUpDemo(pool)).toEqual([`picture for ${CRYPT.name}`, `added ${OSSUARY.name}`]);
    expect(await maps()).toEqual([
      { name: CRYPT.name, background: `builtin/${CRYPT.picture}` },
      { name: OSSUARY.name, background: `builtin/${OSSUARY.picture}` },
    ]);
    expect(await topUpDemo(pool)).toEqual([]);

    await resetDb(pool);
    expect(await seedDemo(pool)).toBe(true);
    expect((await maps()).map((m) => m.background)).toEqual([`builtin/${CRYPT.picture}`, `builtin/${OSSUARY.picture}`]);
    expect(await topUpDemo(pool)).toEqual([]);
  });
});
