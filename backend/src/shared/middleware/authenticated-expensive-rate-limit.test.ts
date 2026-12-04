import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { isProd } from '../../config/env.js';
import { authenticatedExpensiveRateLimit } from './security.js';

test('#1364 real HTTP actor limit isolates tenant/user and rejects the next request with Retry-After', async (t) => {
  // Deliberately isolated HTTP middleware test: identities are server-side test
  // fixtures, not proof of authentication or PostgreSQL isolation.
  const app = express();
  const fixtures = {
    a: { authMode: 'backend-jwt', tenantId: 'qa-a', userId: 'qa-actor' },
    b: { authMode: 'backend-jwt', tenantId: 'qa-b', userId: 'qa-actor' },
    c: { authMode: 'backend-cookie', tenantId: 'qa-a', userId: 'qa-other' }
  };
  app.use((req, _res, next) => {
    (req as any).context = fixtures[req.header('x-qa-fixture') as keyof typeof fixtures];
    next();
  });
  app.get('/reports', authenticatedExpensiveRateLimit, (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
  await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/reports';
  const request = (fixture: string) => fetch(url, { headers: { 'x-qa-fixture': fixture } });
  const limit = isProd ? 12 : 60;
  for (let i=0; i<limit; i++) {
    const response = await request('a');
    assert.equal(response.status,200);
    await response.json();
  }
  const limited = await request('a');
  assert.equal(limited.status,429);
  assert.match(limited.headers.get('retry-after') || '', /^[1-9][0-9]*$/);
  assert.equal((await limited.json()).ok,false);
  for (const fixture of ['b','c']) {
    const response=await request(fixture);
    assert.equal(response.status,200);
    await response.json();
  }
});
