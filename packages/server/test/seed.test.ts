/* The demo seed, and bringing a demo seeded before the second map up to date. */

import { heightAt, laddersList, mapFromRows } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CRYPT, OSSUARY } from '../src/demoMaps';
import { seedDemo, topUpDemo } from '../src/seed';
import { VILLAGE } from '../src/village';
import { createAccount, createCampaign, createScene, loadScene, openSession, submitSceneIntent } from '../src/store';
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
    expect(await topUpDemo(pool)).toEqual([`picture for ${CRYPT.name}`, `encounter for ${CRYPT.name}`, `added ${OSSUARY.name}`, `added ${VILLAGE.name}`]);
    expect(await maps()).toEqual([
      { name: CRYPT.name, background: `builtin/${CRYPT.picture}` },
      { name: OSSUARY.name, background: `builtin/${OSSUARY.picture}` },
      { name: VILLAGE.name, background: `builtin/${VILLAGE.picture}` },
    ]);
    expect(await topUpDemo(pool)).toEqual([]);
    /* A deleted encounter is not made again. */
    const s1 = (await pool.query<{ scene_id: number }>('SELECT scene_id FROM gw.scene ORDER BY scene_id LIMIT 1')).rows[0]!.scene_id;
    await submitSceneIntent(pool, {
      accountId,
      sessionId,
      intentNo: 2,
      campaignId,
      sceneId: Number(s1),
      intent: { type: 'encounter.delete', encounterId: 'e1' },
    });
    expect(await topUpDemo(pool)).toEqual([]);

    await resetDb(pool);
    expect(await seedDemo(pool)).toBe(true);
    expect((await maps()).map((m) => m.background)).toEqual([`builtin/${CRYPT.picture}`, `builtin/${OSSUARY.picture}`, `builtin/${VILLAGE.picture}`]);
    /* Each map has one encounter: every monster on it, all the players. */
    for (const { campaign_id, scene_id } of (await pool.query<{ campaign_id: number; scene_id: number }>('SELECT campaign_id, scene_id FROM gw.scene')).rows) {
      const state = (await loadScene(pool, Number(campaign_id), Number(scene_id)))!;
      const monsters = state.tokenOrder.filter((id) => state.tokens[id]!.kind === 'monster');
      expect(state.encounters).toHaveLength(1);
      expect([...state.encounters![0]!.monsters].sort()).toEqual([...monsters].sort());
      expect(state.encounters![0]!.allCharacters).toBe(true);
    }
    expect(await topUpDemo(pool)).toEqual([]);
    /* A character of every class, all approved in the campaign and standing in the crypt hall. */
    const party = (
      await pool.query<{ name: string; cls: string; level: number; scene_id: number | null; status: string }>(
        `SELECT name, build->>'classId' AS cls, level, scene_id, state->'campaign'->>'status' AS status FROM gw.character ORDER BY character_id`,
      )
    ).rows;
    expect(party.map((c) => c.cls.replace('srd51:class:', '')).sort()).toEqual([
      'barbarian',
      'bard',
      'cleric',
      'druid',
      'fighter',
      'fighter',
      'monk',
      'paladin',
      'ranger',
      'rogue',
      'sorcerer',
      'warlock',
      'wizard',
    ]);
    expect(party.every((c) => c.scene_id !== null && c.status === 'approved')).toBe(true);
  });

  it('builds the village: 200 ft square, the brook in a gully forded by two ramps, a ladder from the mill yard', async () => {
    await seedDemo(pool);
    const row = (await pool.query<{ campaign_id: number; scene_id: number }>('SELECT campaign_id, scene_id FROM gw.scene WHERE name = $1', [VILLAGE.name]))
      .rows[0]!;
    const state = (await loadScene(pool, Number(row.campaign_id), Number(row.scene_id)))!;
    expect(state.map).toMatchObject({ width: 200, height: 200 });
    const b = { map: state.map, heights: state.heights };
    expect(heightAt(b, { x: 100, y: 120 })).toBe('middle');
    expect(heightAt(b, { x: 20, y: 160 })).toBe('low');
    expect(heightAt(b, { x: 100, y: 152 })).toBe('ramp');
    expect(laddersList({ width: 200, height: 200 }, state.heights)).toHaveLength(1);
    expect(state.tokenOrder.filter((id) => state.tokens[id]!.kind === 'monster')).toHaveLength(6);
  });

  it('tops up a demo seeded before the rest of the party', async () => {
    await resetDb(pool);
    await seedDemo(pool);
    /* As if those two were never made: the top-up goes by name. */
    await pool.query(`UPDATE gw.character SET name = name || ' (old)' WHERE name IN ('Fizzwick', 'Brother Oslo')`);
    expect(await topUpDemo(pool)).toEqual(['added Brother Oslo', 'added Fizzwick']);
    expect(await topUpDemo(pool)).toEqual([]);
  });
});
