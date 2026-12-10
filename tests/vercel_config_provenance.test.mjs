import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectVercelConfigProvenance } from '../scripts/vercel-config-provenance.mjs';

const config = (deploymentEnabled) => JSON.stringify({ git: { deploymentEnabled } });

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'vercel-config-provenance-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'frontend'));
  const root = config(false);
  const frontend = config({ '**': false, main: true });
  writeFileSync(join(cwd, 'vercel.json'), root);
  writeFileSync(join(cwd, 'frontend/vercel.json'), frontend);
  return { cwd, frontend };
}

test('records an exact workspace overlay without substituting the tracked configs', (t) => {
  const { cwd, frontend } = fixture(t);
  const git = (...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '--quiet');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c',
    'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '-m', 'fixture');
  const clean = collectVercelConfigProvenance(cwd);
  assert.match(clean.gitHead, /^[0-9a-f]{40}$/);
  assert.deepEqual(clean.workspace, clean.tracked);
  assert.notEqual(clean.tracked.root, clean.tracked.frontend);

  writeFileSync(join(cwd, 'vercel.json'), frontend);
  const overlaid = collectVercelConfigProvenance(cwd);
  assert.equal(overlaid.workspace.root, overlaid.workspace.frontend);
  assert.equal(overlaid.gitHead, clean.gitHead);
  assert.deepEqual(overlaid.tracked, clean.tracked);
});

test('preserves visible workspace fingerprints when Git metadata is unavailable', (t) => {
  const { cwd } = fixture(t);
  const recorded = collectVercelConfigProvenance(cwd);
  assert.equal(recorded.gitHead, null);
  assert.deepEqual(recorded.tracked, { root: null, frontend: null });
  assert.match(recorded.workspace.root, /^[0-9a-f]{64}$/);
  assert.match(recorded.workspace.frontend, /^[0-9a-f]{64}$/);
});
