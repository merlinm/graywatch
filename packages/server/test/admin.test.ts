/*
 * The site admin: unlocked by the token from the server's settings, it lists
 * the players, bans and unbans them, and signs in as one and back again.
 */

import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/gateway';
import { seedDemo } from '../src/seed';
import { newPool, resetDb } from './db';

const TOKEN = 'the-admin-token-for-tests';
const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let base = '';

beforeAll(async () => {
  await resetDb(pool);
  await seedDemo(pool);
  gateway = createGateway({ pool, devSignIn: true, adminToken: TOKEN });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

/* A browser: its cookies, kept as the server sets and clears them. */
function browser() {
  const jar = new Map<string, string>();
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`http://${base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of r.headers.getSetCookie()) {
      const [kv, ...flags] = c.split(';');
      const [k, ...v] = kv!.split('=');
      if (flags.some((f) => f.trim() === 'Max-Age=0')) jar.delete(k!);
      else jar.set(k!, v.join('='));
    }
    return { status: r.status, body: (await r.json()) as any };
  };
  return { call, jar };
}

async function accountIds() {
  const accounts = (await (await fetch(`http://${base}/api/dev/accounts`)).json()) as { accountId: number; displayName: string }[];
  return Object.fromEntries(accounts.map((a) => [a.displayName, a.accountId]));
}

async function signedIn(name: string) {
  const b = browser();
  expect((await b.call('POST', '/dev/signin', { accountId: (await accountIds())[name] })).status).toBe(200);
  return b;
}

describe('the site admin', () => {
  it('is unlocked by the token alone, and only that', async () => {
    expect((await (await fetch(`http://${base}/api/auth/methods`)).json()).admin).toBe(true);
    const morgan = await signedIn('Morgan');
    expect((await morgan.call('GET', '/admin/me')).body).toEqual({ admin: false, impersonating: false });
    expect((await morgan.call('GET', '/admin/accounts')).status).toBe(403);
    expect((await morgan.call('POST', '/admin/unlock', { token: 'wrong' })).status).toBe(403);
    expect((await morgan.call('POST', '/admin/unlock', { token: TOKEN })).status).toBe(200);
    expect((await morgan.call('GET', '/admin/me')).body.admin).toBe(true);

    /* A cookie made up without the token is no unlock. */
    const forger = await signedIn('Alice');
    forger.jar.set('gw_admin', `${Date.now() + 60_000}.bm90IGEgc2lnbmF0dXJl`);
    expect((await forger.call('GET', '/admin/accounts')).status).toBe(403);

    const list = (await morgan.call('GET', '/admin/accounts')).body as any[];
    expect(list.map((a) => a.displayName)).toEqual(expect.arrayContaining(['Morgan', 'Alice', 'Bob']));
    expect(list.find((a) => a.displayName === 'Morgan').you).toBe(true);
    expect(list.every((a) => a.banned === null)).toBe(true);

    expect((await morgan.call('POST', '/admin/lock')).status).toBe(200);
    expect((await morgan.call('GET', '/admin/accounts')).status).toBe(403);
  });

  it('bans a player out of every sign-in, and unbans them', async () => {
    const ids = await accountIds();
    const admin = await signedIn('Morgan');
    await admin.call('POST', '/admin/unlock', { token: TOKEN });
    const bob = await signedIn('Bob');
    expect((await bob.call('GET', '/me')).status).toBe(200);

    expect((await admin.call('POST', `/admin/accounts/${ids.Morgan}/ban`, { banned: true })).status).toBe(409);
    expect((await admin.call('POST', `/admin/accounts/${ids.Bob}/ban`, { banned: true })).body).toEqual({ accountId: ids.Bob, banned: true });
    expect((await bob.call('GET', '/me')).status).toBe(401);
    expect((await browser().call('POST', '/dev/signin', { accountId: ids.Bob })).status).toBe(403);
    expect((await admin.call('GET', '/admin/accounts')).body.find((a: any) => a.accountId === ids.Bob).banned).not.toBeNull();
    /* Nobody acts as a banned account either. */
    expect((await admin.call('POST', `/admin/accounts/${ids.Bob}/impersonate`)).status).toBe(404);

    expect((await admin.call('POST', `/admin/accounts/${ids.Bob}/ban`, { banned: false })).status).toBe(200);
    expect((await (await signedIn('Bob')).call('GET', '/me')).status).toBe(200);
  });

  it('signs in as a player, then back as the admin', async () => {
    const ids = await accountIds();
    const admin = await signedIn('Morgan');
    await admin.call('POST', '/admin/unlock', { token: TOKEN });
    expect((await admin.call('POST', `/admin/accounts/${ids.Alice}/impersonate`)).status).toBe(200);
    expect((await admin.call('GET', '/me')).body.displayName).toBe('Alice');
    expect((await admin.call('GET', '/admin/me')).body).toEqual({ admin: true, impersonating: true });
    /* On to another: back still leads to the admin's own account. */
    expect((await admin.call('POST', `/admin/accounts/${ids.Bob}/impersonate`)).status).toBe(200);
    const asBob = admin.jar.get('gw_signin')!;
    expect((await admin.call('GET', '/me')).body.displayName).toBe('Bob');

    expect((await admin.call('POST', '/admin/return')).status).toBe(200);
    expect((await admin.call('GET', '/me')).body.displayName).toBe('Morgan');
    expect((await admin.call('GET', '/admin/me')).body.impersonating).toBe(false);
    /* The sign-in as Bob is over. */
    const stale = browser();
    stale.jar.set('gw_signin', asBob);
    expect((await stale.call('GET', '/me')).status).toBe(401);
  });

  it('is not there without a token', async () => {
    const plain = createGateway({ pool, devSignIn: true });
    await new Promise<void>((r) => plain.server.listen(0, '127.0.0.1', r));
    const at = `http://127.0.0.1:${(plain.server.address() as AddressInfo).port}/api`;
    expect((await (await fetch(`${at}/auth/methods`)).json()).admin).toBe(false);
    expect((await fetch(`${at}/admin/me`)).status).toBe(404);
    await plain.close();
  });
});
