/* Serving HTTPS itself (no reverse proxy), and taking up a renewed certificate without a restart. */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createGateway } from '../src/gateway';
import { newPool, resetDb } from './db';

const pool = newPool();
let gateway: ReturnType<typeof createGateway>;
let port = 0;

/** A self-signed certificate for a name. */
function selfSigned(name: string) {
  const dir = mkdtempSync(join(tmpdir(), 'gw-tls-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      '-nodes',
      '-days',
      '1',
      '-subj',
      `/CN=${name}`,
      '-keyout',
      join(dir, 'key.pem'),
      '-out',
      join(dir, 'cert.pem'),
    ],
    { stdio: 'ignore' },
  );
  return { cert: readFileSync(join(dir, 'cert.pem')), key: readFileSync(join(dir, 'key.pem')) };
}

/** GET over HTTPS; also says which certificate the server showed. */
const get = (path: string) =>
  new Promise<{ status: number; body: string; cn: string }>((resolve, reject) => {
    /* A fresh connection each time (no keep-alive), so a renewed certificate shows. */
    const req = https.get({ host: '127.0.0.1', port, path, rejectUnauthorized: false, agent: false }, (res) => {
      const cn = String((res.socket as TLSSocket).getPeerCertificate().subject.CN);
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode!, body, cn }));
    });
    req.on('error', reject);
  });

beforeAll(async () => {
  await resetDb(pool);
  gateway = createGateway({ pool, devSignIn: false, tls: selfSigned('first.test') });
  await new Promise<void>((r) => gateway.server.listen(0, '127.0.0.1', r));
  port = (gateway.server.address() as AddressInfo).port;
});

afterAll(async () => {
  await gateway.close();
  await pool.end();
});

it('answers over HTTPS, and shows a renewed certificate to the next connection', async () => {
  const first = await get('/api/health');
  expect(first).toMatchObject({ status: 200, cn: 'first.test' });
  expect(JSON.parse(first.body)).toEqual({ ok: true });

  gateway.setTls(selfSigned('renewed.test'));
  expect((await get('/api/health')).cn).toBe('renewed.test');
});
