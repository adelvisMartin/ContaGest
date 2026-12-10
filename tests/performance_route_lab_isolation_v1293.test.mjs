import assert from 'node:assert/strict';
import test from 'node:test';
import { assertLocalLabOrigin, isAllowedLabRequest } from '../qa/support/performance-lab-isolation-v1293.mjs';

const approved = 'http://127.0.0.1:8080';

test('#1293 accepts local base URL and strips only a path, not the origin', () => {
  assert.equal(assertLocalLabOrigin(`${approved}/hipico-control/`), approved);
  assert.equal(assertLocalLabOrigin('http://[::1]:8080/test'), 'http://[::1]:8080');
  assert.equal(isAllowedLabRequest(`${approved}/api/auth/me`, approved), true);
  assert.equal(isAllowedLabRequest(`${approved}/assets/app.js?x=1`, approved), true);
});

test('#1293 blocks external, non-http and cross-port origins', () => {
  for (const url of [
    'https://example.com/api/test', 'https://fonts.example.com/css',
    'http://127.0.0.1:9090/api/test', 'http://localhost:8080/api/test',
    'file:///etc/passwd', 'data:text/html,hello', 'blob:https://example.com/abc',
    'not-a-url', 'http://user:secret@127.0.0.1:8080/api/data',
    'http://127.0.0.1.evil.com:8080/test',
  ]) assert.equal(isAllowedLabRequest(url, approved), false, url);
});

test('#1293 rejects remote or malformed harness base URLs', () => {
  for (const url of ['https://example.com', 'https://evil.local', 'file:///tmp',
    'http://user:pw@127.0.0.1:8080', 'not-a-url', 'http://127.0.0.1.evil.com:8080']) {
    assert.throws(() => assertLocalLabOrigin(url), /PERF1293_REMOTE_ORIGIN_FORBIDDEN/, url);
    assert.equal(isAllowedLabRequest(`${approved}/api/test`, url), false);
  }
});

test('#1293 detects redirect targets which page.route may not intercept', async () => {
  const { isAllowedLabRedirect } = await import('../qa/support/performance-lab-isolation-v1293.mjs');
  for (const location of ['/login', '../assets/app.js', `${approved}/api/auth/me`]) {
    assert.equal(isAllowedLabRedirect(location, `${approved}/nested/path`, approved), true, location);
  }
  for (const location of ['//example.com/test', 'https://example.com',
    'http://127.0.0.1:9090/test', 'http://localhost:8080/test', 'javascript:alert(1)',
    'http://[bad-host', '']) {
    assert.equal(isAllowedLabRedirect(location, `${approved}/nested/path`, approved), false, location);
  }
});

test('#1293 allows only WebSocket upgrades to the exact local HTTP origin', async () => {
  const { isAllowedLabSocket } = await import('../qa/support/performance-lab-isolation-v1293.mjs');
  assert.equal(isAllowedLabSocket('ws://127.0.0.1:8080/@vite/client', approved), true);
  assert.equal(isAllowedLabSocket('wss://[::1]:8080/ws', 'https://[::1]:8080'), true);
  for (const url of ['ws://127.0.0.1:9090/socket', 'wss://127.0.0.1:8080/ws',
    'ws://localhost:8080/socket', 'ws://127.0.0.1.evil.com:8080',
    'ws://user:pw@127.0.0.1:8080', 'wss://example.com/socket',
    'javascript:alert(1)', 'not-a-url']) {
    assert.equal(isAllowedLabSocket(url, approved), false, url);
  }
});

test('#1293 synthetic same-origin BCV response satisfies the real rate service without provider fallback', async (t) => {
  const { fixtureForRequest } = await import('../qa/support/erp-system-fixtures-v155.mjs');
  const { BackendApi } = await import('../frontend/src/services/backendApi.js');
  const { BcvService } = await import('../frontend/src/services/bcvService.js');
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  const local = t.mock.method(BackendApi, 'request', async (pathname) => {
    const url = new URL('/api/v1' + pathname, approved);
    assert.equal(isAllowedLabRequest(url.href, approved), true);
    const fixture = fixtureForRequest({ url: url.href });
    assert.equal(fixture.status, 200);
    return fixture.body.data;
  });
  const foreign = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Browser fallback attempted in the isolated lab');
  });
  const rate = await BcvService.fetchRate({ allowStale: false });
  assert.equal(local.mock.callCount(), 1);
  assert.equal(foreign.mock.callCount(), 0);
  assert.equal(rate.rate, 40.25);
  assert.equal(rate.stale, false);
  assert.match(rate.source, /sintética/);
  assert.equal(fixtureForRequest({url: approved + '/api/v1/currency/bcv', state:'error'}).status, 500);
  assert.notEqual(fixtureForRequest({url: approved + '/api/v1/currency/bcv/providers'}).body.data.rate, 40.25);
});
