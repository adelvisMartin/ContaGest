import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const paths = { root: 'vercel.json', frontend: 'frontend/vercel.json' };
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fingerprintFile(path) {
  try {
    return sha256(readFileSync(path));
  } catch {
    return null;
  }
}

function gitOutput(cwd, args) {
  const result = spawnSync('git', args, {
    cwd,
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 2_000
  });
  return result.status === 0 ? result.stdout : null;
}

export function collectVercelConfigProvenance(cwd = root) {
  const head = gitOutput(cwd, ['rev-parse', '--verify', 'HEAD'])?.toString('utf8').trim();
  const gitHead = /^[0-9a-f]{40}$/i.test(head ?? '') ? head.toLowerCase() : null;
  const workspace = {};
  const tracked = {};
  for (const [key, path] of Object.entries(paths)) {
    workspace[key] = fingerprintFile(join(cwd, path));
    const blob = gitHead && gitOutput(cwd, ['show', `${gitHead}:${path}`]);
    tracked[key] = blob ? sha256(blob) : null;
  }
  return { gitHead, workspace, tracked };
}

export function logVercelConfigProvenance(stage) {
  // Only fixed paths' fingerprints, not contents, environment values or errors.
  console.log(`[vercel-config-provenance] ${JSON.stringify({ stage, ...collectVercelConfigProvenance() })}`);
}
