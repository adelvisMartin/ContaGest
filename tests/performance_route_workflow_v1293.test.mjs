import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../.github/workflows/performance-route-v1293.yml', import.meta.url), 'utf8');
const trigger = source.split('\n  pull_request:\n')[1]?.split('\n  workflow_dispatch:')[0];
const paths = trigger?.match(/^      - '([^']+)'$/gm)?.map(line => line.slice(9, -1)) || [];

test('#1293 route lab CI rechecks changes to canonical input owners', () => {
  assert.ok(trigger, 'Expected pull_request route-lab trigger');
  for (const dependency of [
    'qa/support/module-visual-catalog.mjs',
    'frontend/src/data/pageRegistry.js',
    'qa/support/erp-system-fixtures-v155.mjs',
    'qa/support/playwright-determinism.mjs',
    'playwright.config.mjs',
  ]) {
    assert.ok(paths.includes(dependency), "Missing required performance lab CI dependency: " + dependency);
  }
});

test('#1293 route lab CI runs on affected frontend render owners', () => {
  for (const owner of [
    'frontend/src/pages/**',
    'frontend/src/components/**',
    'frontend/src/styles/**',
    'frontend/src/app.js',
    'frontend/index.html',
    'frontend/vite.config.js',
  ]) {
    assert.ok(paths.includes(owner), `Missing frontend performance owner: ${owner}`);
  }
});

test('#1293 route lab CI retains exact candidate checkout and Chromium gate', () => {
  assert.match(source, /CANDIDATE_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/);
  assert.match(source, /ref: \$\{\{ env\.CANDIDATE_SHA \}\}/);
  assert.match(source, /run: npm run test:perf:routes:1293/);
  assert.match(source, /run: npm run perf:routes:1293/);
  assert.match(source, /run: npx playwright install --with-deps chromium/);
});

test('#1293 Vite dev transport does not override the served HMR origin', () => {
  const config = readFileSync(new URL('../frontend/vite.config.js', import.meta.url), 'utf8');
  const server = config.split('  server: {')[1]?.split('  preview: {')[0];
  assert.ok(server);
  assert.match(server, /strictPort: true/);
  assert.doesNotMatch(server, /hmr\s*:/, 'HMR must derive the host and protocol from the served page');
});

test('#1293 Vite actually injects the browser API environment', async () => {
  const { createServer } = await import('vite');
  const { fileURLToPath } = await import('node:url');
  const { resolveApprovedApiBase } = await import('../frontend/src/services/apiBaseOriginPolicy.mjs');
  const vite = await createServer({
    configFile: false, root: fileURLToPath(new URL('../frontend/', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
  });
  try {
    const module = await vite.transformRequest('/src/services/backendApi.js');
    assert.match(module.code, /import\.meta\.env\s*=.*DEV/);
    assert.doesNotMatch(module.code, /import\.meta\?\.env/);
  } finally {
    await vite.close();
  }
  const local = { currentOrigin: 'http://127.0.0.1:8080' };
  assert.equal(resolveApprovedApiBase('/api/v1', {...local, development: true}), '/api/v1');
  assert.equal(resolveApprovedApiBase('/api/v1', {...local, development: false}), '');
});

test('#1293 capture points the development API at the isolated loopback origin', () => {
  const capture = source.split('      - name: Capture 60-route Chromium render baseline\n')[1]?.split('      - name:')[0];
  assert.match(capture, /VITE_API_BASE_URL: \/api\/v1/);
  assert.match(capture, /run: npm run perf:routes:1293/);
  assert.ok(paths.includes('frontend/src/services/backendApi.js'));
  assert.ok(paths.includes('frontend/src/services/apiBaseOriginPolicy.mjs'));
});
