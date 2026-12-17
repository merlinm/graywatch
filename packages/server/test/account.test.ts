/*
 * The account page: the name every other player sees is the account's own
 * choice, and no two accounts share one (letter case aside).
 */

import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/gateway';
import { seedDemo } from '../src/seed';
import { createAccount } from '../src/store';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  gateway = createGateway({ pool, devSignIn: true });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

async function signIn(name: string) {
  const accounts = (await (await fetch(`http://${base}/api/dev/accounts`)).json()) as { accountId: number; displayName: string }[];
  const res = await fetch(`http://${base}/api/dev/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ accountId: accounts.find((x) => x.displayName === name)!.accountId }),
  });
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  return async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`http://${base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
}

describe('account names', () => {
  it('renames an account to a name nobody else has', async () => {
    const alice = await signIn('Alice');
    expect((await alice('PUT', '/account', { displayName: '  Ash   of the Vale ' })).body).toEqual({ displayName: 'Ash of the Vale' });
    expect((await alice('GET', '/me')).body.displayName).toBe('Ash of the Vale');

    const bob = await signIn('Bob');
    const taken = await bob('PUT', '/account', { displayName: 'ash OF the vale' });
    expect([taken.status, taken.body.code]).toEqual([409, 'taken']);
    for (const bad of ['Al', 'x'.repeat(25), '-dash', 'Bob<script>', 7, null])
      expect((await bob('PUT', '/account', { displayName: bad })).status, String(bad)).toBe(400);
    /* Your own name again, in other letter case, is fine. */
    expect((await alice('PUT', '/account', { displayName: 'ASH of the Vale' })).status).toBe(200);
  });

  it('keeps which dice the account sees roll, and where it sees damage numbers', async () => {
    const bob = await signIn('Bob');
    expect((await bob('GET', '/me')).body.diceRolls).toBe('players');
    expect((await bob('PUT', '/account/dice', { diceRolls: 'everything' })).body).toEqual({ diceRolls: 'everything' });
    expect((await bob('GET', '/me')).body.diceRolls).toBe('everything');
    expect((await bob('PUT', '/account/dice', { diceRolls: 'all' })).status).toBe(400);
    expect((await bob('PUT', '/account/dice', { diceRolls: 'some' })).status).toBe(400);
    expect((await bob('GET', '/me')).body.numbersAt).toBe('map');
    expect((await bob('PUT', '/account/numbers', { numbersAt: 'initiative' })).body).toEqual({ numbersAt: 'initiative' });
    expect((await bob('GET', '/me')).body.numbersAt).toBe('initiative');
    expect((await bob('PUT', '/account/numbers', { numbersAt: 'tokens' })).status).toBe(400);
  });

  it('shows the welcome window until the account turns it off', async () => {
    const bob = await signIn('Bob');
    expect((await bob('GET', '/me')).body.showWelcome).toBe(true);
    expect((await bob('PUT', '/account/welcome', { showWelcome: false })).body).toEqual({ showWelcome: false });
    expect((await bob('GET', '/me')).body.showWelcome).toBe(false);
    expect((await bob('PUT', '/account/welcome', { showWelcome: 'no' })).status).toBe(400);
  });

  it('gives a new account a free name', async () => {
    const a = await createAccount(pool, 'Adventurer');
    const b = await createAccount(pool, 'adventurer');
    const names = (await pool.query('SELECT display_name FROM gw.account WHERE account_id = ANY($1) ORDER BY account_id', [[a, b]])).rows.map(
      (r) => r.display_name,
    );
    expect(names).toEqual(['Adventurer', 'adventurer 2']);
  });
});
