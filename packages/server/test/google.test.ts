/* Google sign-in, against a stand-in for Google's token endpoint. */

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/gateway';
import { allowed, parseAllow } from '../src/google';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let google: http.Server;
let base = '';

/* What the stand-in Google answers for each code. */
const people: Record<string, Record<string, unknown>> = {};
const idToken = (claims: Record<string, unknown>) =>
  ['{"alg":"RS256"}', JSON.stringify(claims), 'sig'].map((x) => Buffer.from(x).toString('base64url')).join('.');
const claims = (over: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: 'client-1',
  exp: Math.floor(Date.now() / 1000) + 600,
  sub: '1001',
  email: 'Ada@Example.org',
  email_verified: true,
  name: 'Ada Quill',
  ...over,
});

beforeAll(async () => {
  await resetDb(pool);
  google = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const q = new URLSearchParams(body);
      const who = people[q.get('code') ?? ''];
      const ok = who && q.get('client_secret') === 'secret-1' && q.get('grant_type') === 'authorization_code';
      res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' });
      res.end(JSON.stringify(ok ? { id_token: idToken(who) } : { error: 'invalid_grant' }));
    });
  });
  await new Promise<void>((r) => google.listen(0, '127.0.0.1', r));
  gateway = createGateway({
    pool,
    devSignIn: false,
    google: {
      clientId: 'client-1',
      clientSecret: 'secret-1',
      publicUrl: 'https://play.example.test',
      allow: ['ada@example.org', '@guild.test'],
      tokenUrl: `http://127.0.0.1:${(google.address() as AddressInfo).port}/token`,
    },
  });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await gateway.close();
  await new Promise((r) => google.close(r));
  await pool.end();
});

const get = (path: string, cookie = '') => fetch(`${base}${path}`, { headers: { cookie }, redirect: 'manual' });
const cookies = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]!);

/** The whole round trip: to Google and back with `code`, as a browser would. */
async function signIn(code: string, next = '/invite/abc') {
  const start = await get(`/api/auth/google?next=${encodeURIComponent(next)}`);
  expect(start.status).toBe(302);
  const to = new URL(start.headers.get('location')!);
  expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  expect(to.searchParams.get('redirect_uri')).toBe('https://play.example.test/api/auth/google/callback');
  const oauth = cookies(start)[0]!;
  const back = await get(`/api/auth/google/callback?code=${code}&state=${to.searchParams.get('state')}`, oauth);
  expect(back.status).toBe(302);
  const signin = cookies(back).find((c) => c.startsWith('gw_signin=') && c !== 'gw_signin=');
  return { location: back.headers.get('location')!, signin };
}

describe('Google sign-in', () => {
  it('says which sign-ins this server offers', async () => {
    expect(await (await get('/api/auth/methods')).json()).toEqual({ google: true, dev: false, admin: false });
    expect((await get('/api/dev/accounts')).status).toBe(404);
  });

  it('makes an account on the first sign-in and finds it again after', async () => {
    people.c1 = claims();
    const first = await signIn('c1');
    expect(first.location).toBe('/#/invite/abc');
    const me = await (await get('/api/me', first.signin)).json();
    /* Not the name Google gives: the account chooses its own. */
    expect(me.displayName).toBe('Adventurer');

    people.c2 = claims({ name: 'Ada Q.' });
    const again = await signIn('c2', '/');
    expect(again.location).toBe('/#/');
    const ids = await pool.query('SELECT account_id, email FROM gw.account_login');
    expect(ids.rows).toEqual([{ account_id: expect.anything(), email: 'ada@example.org' }]);
    expect((await pool.query('SELECT count(*)::int AS n FROM gw.account')).rows[0].n).toBe(1);
  });

  it('turns away who is not invited, an unverified email, and a token for another site', async () => {
    people.c3 = claims({ sub: '2002', email: 'eve@example.org' });
    people.c4 = claims({ sub: '2003', email: 'bo@guild.test', email_verified: false });
    people.c5 = claims({ sub: '2004', email: 'cy@guild.test', aud: 'someone-else' });
    for (const [code, why] of [
      ['c3', 'not invited'],
      ['c4', 'no verified email'],
      ['c5', 'another site'],
    ] as const) {
      const r = await signIn(code);
      expect(r.signin).toBeUndefined();
      expect(decodeURIComponent(r.location)).toContain(why);
      expect(r.location).toMatch(/#\/invite\/abc$/);
    }
    people.c6 = claims({ sub: '2005', email: 'cy@guild.test', name: '' });
    expect((await signIn('c6')).signin).toBeDefined();
    expect(
      (await pool.query("SELECT display_name FROM gw.account a JOIN gw.account_login l USING (account_id) WHERE l.subject = '2005'")).rows[0].display_name,
    ).toBe('Adventurer 2');
  });

  it('refuses a callback whose state does not match the one it sent', async () => {
    people.c7 = claims();
    const start = await get('/api/auth/google');
    const back = await get(`/api/auth/google/callback?code=c7&state=forged`, cookies(start)[0]);
    expect(back.status).toBe(302);
    expect(cookies(back).some((c) => c.startsWith('gw_signin='))).toBe(false);
    expect(back.headers.get('location')).toMatch(/signin_error=/);
  });

  it('only comes back to a page of this site', async () => {
    people.c8 = claims();
    expect((await signIn('c8', '//evil.example/x')).location).toBe('/#/');
  });

  it('reads the allow list', () => {
    expect(parseAllow(' A@b.org, @Guild.test\nc@d.org ')).toEqual(['a@b.org', '@guild.test', 'c@d.org']);
    expect(allowed([], 'anyone@x.org')).toBe(true);
    expect(allowed(['@guild.test'], 'x@guild.test')).toBe(true);
    expect(allowed(['@guild.test'], 'x@notguild.test')).toBe(false);
  });
});
