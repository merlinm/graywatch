/*
 * The demo battle's autoplay: with the bot on one side and the same rules
 * standing in for the person on the other, the fight goes on, round after
 * round, until one side is down, without the bot getting stuck.
 */

import { creatureOf, isAlive, type Creature } from '@graywatch/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { avgDice, botStep, demoBot, demoWorld, intentKey, type BotSeat } from '../src/demoBot';
import { startDemo } from '../src/demoCampaign';
import { seedDemo } from '../src/seed';
import { openSession, submitSceneIntent } from '../src/store';
import { newPool, resetDb } from './db';

const pool = newPool();
let alice = 0;

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  alice = Number((await pool.query("SELECT account_id FROM gw.account WHERE display_name = 'Alice'")).rows[0].account_id);
});

afterAll(async () => {
  await pool.end();
});

describe('dice', () => {
  it('averages', () => {
    expect(avgDice('2d6')).toBe(7);
    expect(avgDice('1d8+2')).toBe(6.5);
    expect(avgDice('d4')).toBe(2.5);
  });
});

/** Plays a demo out: the bot runner for its side, botStep for the person's. Returns the rounds it took and who is standing. */
async function playOut(side: 'player' | 'gm', seat: (accountId: number) => BotSeat) {
  const { campaignId, sceneId } = await startDemo(pool, alice, side, 3);
  const bot = demoBot(pool, { pauseMs: 0 });
  const me = seat(alice);
  const sessionId = await openSession(pool, alice);
  let n = 0;
  let stuck = 0;
  let last = '';
  for (let i = 0; i < 3000; i++) {
    bot.poke(campaignId, sceneId, true);
    await bot.idle();
    const w = (await demoWorld(pool, campaignId, sceneId))!;
    const all = Object.keys(w.scene.tokens).map((id) => creatureOf(w, id)!);
    const standing = (s: string) => all.filter((c) => c.side === s && isAlive(c) && c.hp > 0).length;
    if (!standing('party') || !standing('foe') || w.scene.combat!.round > 20) return { w, standing, all };
    const intent = botStep(w, me);
    if (!intent) {
      /* Neither side has a move: the bot left something undone. */
      expect.fail(`nobody moves: round ${w.scene.combat!.round}, turn of ${w.scene.combat!.order[w.scene.combat!.turnIndex]}`);
    }
    const r = await submitSceneIntent(pool, { accountId: alice, sessionId, intentNo: ++n, campaignId, sceneId, intent: intent! });
    const key = intentKey(intent!) + (r.ok ? '' : r.code);
    stuck = key === last && !r.ok ? stuck + 1 : 0;
    last = key;
    expect(stuck).toBeLessThan(3);
  }
  throw new Error('the fight never ended');
}

describe('the demo bot', () => {
  it('plays the party and the raiders against one person', { timeout: 120_000 }, async () => {
    /* As a player: the person has Tansy; the bot everyone else. */
    const { w, standing, all } = await playOut('player', (id) => ({
      actor: { userId: String(id), role: 'player' },
      plays: (c: Creature) => c.kind === 'character' && c.controller === String(id),
    }));
    expect(w.scene.combat!.round).toBeGreaterThan(1);
    expect(all.some((c) => c.hp < c.maxHp)).toBe(true);
    expect(standing('party') === 0 || standing('foe') === 0).toBe(true);
  });

  it('plays the party against the GM', { timeout: 120_000 }, async () => {
    const { w, all } = await playOut('gm', (id) => ({
      actor: { userId: String(id), role: 'gm' },
      plays: (c: Creature) => c.kind === 'monster',
    }));
    expect(w.scene.combat!.round).toBeGreaterThan(1);
    /* The bot's party hurt the raiders. */
    expect(all.some((c) => c.kind === 'monster' && c.hp < c.maxHp)).toBe(true);
  });

  it('ends the fight as the GM when the person would look round, and only as the GM', async () => {
    const { campaignId, sceneId } = await startDemo(pool, alice, 'player', 0);
    const bot = demoBot(pool, { pauseMs: 0 });
    expect((await demoWorld(pool, campaignId, sceneId))!.scene.combat).toBeTruthy();
    expect(await bot.endFight(campaignId, sceneId)).toBe(true);
    expect((await demoWorld(pool, campaignId, sceneId))!.scene.combat).toBeFalsy();
    /* Running the raiders, the person is the GM: the bot does not. */
    const gmSide = await startDemo(pool, alice, 'gm', 0);
    expect(await bot.endFight(gmSide.campaignId, gmSide.sceneId)).toBe(false);
    bot.stop();
  });
});
