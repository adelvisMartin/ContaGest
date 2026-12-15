import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workflow = await readFile(new URL('../.github/workflows/pr-quality-gate-v1.yml', import.meta.url), 'utf8');

test('Quality Gate usa PostgreSQL efímero y no una base productiva', () => {
  assert.match(workflow, /image:\s*postgres:16-alpine/);
  assert.match(workflow, /contagest_qa|contagest_pr_quality_e2e/);
  assert.match(workflow, /prisma:deploy/);
  assert.match(workflow, /prisma:seed/);
  assert.doesNotMatch(workflow, /supabase\.co/i);
});

test('Quality Gate cubre build, unit/contract, financieros, browser, responsive y accesibilidad', () => {
  for (const command of [
    'npm run typecheck',
    'npm test',
    'npm run build:frontend',
    'npm run build:backend',
    'test:backend:persistence:real',
    'test:backend:financial:real',
    'test:backend:ledger:real',
    'test:backend:idempotency:real',
    'qa/login-captcha-v221.spec.mjs',
    'test:browser:58',
    'test:browser:functional',
    'test:browser:a11y',
    'test:browser:contrast'
  ]) assert.ok(workflow.includes(command), `falta gate ${command}`);
});

test('Quality Gate conserva evidencia por SHA y falla cerrado', () => {
  assert.match(workflow, /CANDIDATE_SHA/);
  assert.match(workflow, /upload-artifact@v4/);
  assert.match(workflow, /Final fail-closed Quality Gate/);
  assert.match(workflow, /needs\.static-contract\.result/);
  assert.match(workflow, /needs\.backend-real\.result/);
  assert.match(workflow, /needs\.browser-runtime\.result/);
  assert.match(workflow, /needs\.pwa-security\.result/);
});

test('production readiness no puede convertirse en false-green', () => {
  assert.match(workflow, /run:\s*node scripts\/production-readiness\.mjs/);
  assert.doesNotMatch(workflow, /production-readiness\.mjs\s*\|\|\s*true/);
  assert.doesNotMatch(workflow, /continue-on-error:\s*true/);
  assert.match(workflow, /production-readiness\.json/);
  assert.match(workflow, /production-readiness\.md/);
});

test('Vercel no se usa como sustituto de QA determinista', () => {
  assert.match(workflow, /vercelPreviewRequired/);
  assert.match(workflow, /BLOCKED_INFRA/);
  assert.doesNotMatch(workflow, /vercel deploy|vercel --prod/i);
});

test('#1410 decimal specialist runs in a fresh approved database without widening its guard', async () => {
  const { assertQaDisposableDatabaseConfig } = await import('../qa/support/disposable-database-guard-v1288.mjs');
  const specialist = await readFile(new URL('../qa/financial-decimal-real-v90.test.ts', import.meta.url), 'utf8');
  const approved = [...(specialist.match(/approvedDatabaseNames:\s*\[([^\]]+)\]/)?.[1] || '').matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(approved, ['contagest_financial_v90_e2e', 'contagest_ledger_v91_api_e2e']);
  const step = workflow.split('      - name: Decimal invariants against real PostgreSQL\n')[1]?.split('\n      - name:')[0] || '';
  const env = { NODE_ENV: 'test' };
  for (const key of ['DATABASE_URL', 'DATABASE_RUNTIME_URL', 'DIRECT_DATABASE_URL']) {
    const value = step.match(new RegExp('^          ' + key + ': (.+)$', 'm'))?.[1];
    assert.ok(value, 'missing specialist alias ' + key);
    env[key] = value;
  }
  assert.equal(new Set([env.DATABASE_URL, env.DATABASE_RUNTIME_URL, env.DIRECT_DATABASE_URL]).size, 1);
  assert.equal(assertQaDisposableDatabaseConfig(env, approved), approved[0]);
  const shared = 'postgresql://postgres:synthetic@127.0.0.1:5432/contagest_pr_quality_e2e?schema=public';
  assert.throws(() => assertQaDisposableDatabaseConfig({ NODE_ENV: 'test', DATABASE_URL: shared }, approved), /QA_EPHEMERAL_DATABASE_REQUIRED/);
  assert.throws(() => assertQaDisposableDatabaseConfig({ ...env, DATABASE_RUNTIME_URL: shared }, approved), /QA_EPHEMERAL_DATABASE_REQUIRED/);
  assert.throws(() => assertQaDisposableDatabaseConfig({ ...env, NODE_ENV: 'production' }, approved), /QA_EPHEMERAL_DATABASE_REQUIRED/);
  const commands = [
    'createdb -h 127.0.0.1 -p 5432 -U postgres --maintenance-db=postgres --template=template0 ' + approved[0],
    "trap 'status=$?; dropdb -h 127.0.0.1 -p 5432 -U postgres --maintenance-db=postgres " + approved[0],
    'psql -h 127.0.0.1 -p 5432 -U postgres -d ' + approved[0] + ' -v ON_ERROR_STOP=1 -f ops/database/prepare-supabase-ephemeral.sql',
    'npm --workspace backend run prisma:deploy',
    'npm --workspace backend run prisma:seed',
    'npm run test:backend:financial:decimal:real'
  ];
  let position = -1;
  for (const command of commands) {
    const next = step.indexOf(command);
    assert.ok(next > position, 'missing or out-of-order command: ' + command);
    position = next;
  }
  assert.match(step, /set -euo pipefail/);
  assert.match(step, /\|\| exit 1; exit "\$status"' EXIT/);
});

test('#1410 ledger authorization and immutability run in their own approved database', async () => {
  const { assertQaDisposableDatabaseConfig } = await import('../qa/support/disposable-database-guard-v1288.mjs');
  const approved = ['contagest_ledger_v91_api_e2e'];
  for (const path of ['ledger-posting-authz-v91.test.ts', 'ledger-posting-real-v91.test.ts']) {
    const source = await readFile(new URL('../qa/' + path, import.meta.url), 'utf8');
    assert.match(source, /assert\.equal\(database\[0\]\?\.name, 'contagest_ledger_v91_api_e2e'/);
  }
  const step = workflow.split('      - name: Ledger posting and authorization\n')[1]?.split('\n      - name:')[0] || '';
  const env = { NODE_ENV: 'test' };
  for (const key of ['DATABASE_URL', 'DATABASE_RUNTIME_URL', 'DIRECT_DATABASE_URL']) {
    const value = step.match(new RegExp('^          ' + key + ': (.+)$', 'm'))?.[1];
    assert.ok(value, 'missing ledger alias ' + key);
    env[key] = value;
  }
  assert.equal(new Set([env.DATABASE_URL, env.DATABASE_RUNTIME_URL, env.DIRECT_DATABASE_URL]).size, 1);
  assert.equal(assertQaDisposableDatabaseConfig(env, approved), approved[0]);
  for (const name of ['contagest_pr_quality_e2e', 'contagest_financial_v90_e2e']) {
    const other = env.DATABASE_URL.replace(approved[0], name);
    assert.throws(() => assertQaDisposableDatabaseConfig({ NODE_ENV: 'test', DATABASE_URL: other }, approved), /QA_EPHEMERAL_DATABASE_REQUIRED/);
    assert.throws(() => assertQaDisposableDatabaseConfig({ ...env, DIRECT_DATABASE_URL: other }, approved), /QA_EPHEMERAL_DATABASE_REQUIRED/);
  }
  assert.throws(() => assertQaDisposableDatabaseConfig({ ...env, NODE_ENV: 'production' }, approved), /QA_EPHEMERAL_DATABASE_REQUIRED/);
  const commands = [
    'createdb -h 127.0.0.1 -p 5432 -U postgres --maintenance-db=postgres --template=template0 ' + approved[0],
    "trap 'status=$?; dropdb -h 127.0.0.1 -p 5432 -U postgres --maintenance-db=postgres " + approved[0],
    'psql -h 127.0.0.1 -p 5432 -U postgres -d ' + approved[0] + ' -v ON_ERROR_STOP=1 -f ops/database/prepare-supabase-ephemeral.sql',
    'npm --workspace backend run prisma:deploy',
    'npm --workspace backend run prisma:seed',
    'npm run test:backend:ledger:real'
  ];
  let position = -1;
  for (const command of commands) {
    const next = step.indexOf(command);
    assert.ok(next > position, 'missing or out-of-order command: ' + command);
    position = next;
  }
  assert.match(step, /set -euo pipefail/);
  assert.match(step, /\|\| exit 1; exit "\$status"' EXIT/);
});
