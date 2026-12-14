import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function read(path) {
  return readFile(new URL(`../${path}`, import.meta.url), 'utf8');
}

test('issue #561 installs versioned fiscal rules, concurrent sequences and evidenced close', async () => {
  const [pkgText, migration, repository, routes, qa, workflow, adr] = await Promise.all([
    read('package.json'),
    read('backend/prisma/migrations/20260927143000_fiscal_authority_v561/migration.sql'),
    read('backend/src/modules/fiscal/fiscal.repository.ts'),
    read('backend/src/modules/fiscal/fiscal.routes.ts'),
    read('qa/fiscal-authority-v561.test.ts'),
    read('.github/workflows/fiscal-authority-v561.yml'),
    read('docs/ADR_FISCAL_AUTHORITY_V561.md')
  ]);

  const pkg = JSON.parse(pkgText);
  assert.equal(pkg.scripts['test:backend:fiscal:authority:real'], 'npm --workspace backend exec -- tsx --test ../qa/fiscal-authority-v561.test.ts');

  for (const token of ['FiscalRuleVersion', 'FiscalSequence', 'FiscalDocumentRuleSnapshot', 'FiscalCloseEvidence', 'effectiveFrom', 'effectiveTo', 'source', 'documentation', 'version']) {
    assert.match(migration, new RegExp(token, 'i'), `migration missing ${token}`);
  }
  assert.doesNotMatch(migration, /DROP\s+(TABLE|COLUMN)/i);

  for (const token of ['Prisma.sql', 'allocateFiscalNumber', 'resolveFiscalRules', 'recordDocumentRuleSnapshots', 'buildCloseEvidence', 'tenantId']) {
    assert.match(repository, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), `repository missing ${token}`);
  }
  assert.doesNotMatch(repository, /\$queryRawUnsafe|\$executeRawUnsafe/);

  for (const token of ['/rules', '/documents/issue', '/close-period', 'Idempotency-Key', 'runFinancialIdempotentMutation', 'assertFiscalClosePreconditions', 'postCloseHash']) {
    assert.ok(routes.includes(token), `fiscal routes missing ${token}`);
  }
  assert.match(routes, /fiscal\.reopen/);

  for (const token of ['concurrent', 'Promise.all', 'Idempotency-Key', 'closed', 'historical', 'tenant A', 'tenant B', 'GITHUB_SHA']) {
    assert.match(qa, new RegExp(token, 'i'), `real PostgreSQL regression missing ${token}`);
  }

  assert.match(workflow, /postgres:17-alpine/);
  assert.match(workflow, /test:backend:fiscal:authority:real/);
  assert.match(workflow, /upload-artifact@v7/);
  assert.match(workflow, /CANDIDATE_SHA/);
  assert.match(adr, /vigencia/i);
  assert.match(adr, /provenance/i);
  assert.match(adr, /concurrencia/i);
  assert.match(adr, /cierre/i);
});

test('fiscal period lock projects a Prisma-supported result without changing the lock key', async () => {
  const repository=await read('backend/src/modules/fiscal/fiscal.repository.ts');
  const block=repository.slice(repository.indexOf('export async function lockFiscalPeriodMutation'),repository.indexOf('export type FiscalRuleVersionRow'));
  assert.match(block,/pg_advisory_xact_lock\(\s*hashtextextended\(\$\{'fiscal-period:'\+tenantId\+':'\+period\}, 910\)\s*\)::text AS "locked"/);
  assert.doesNotMatch(block,/pg_advisory_unlock/);
});


test('all canonical fiscal advisory lock results are Prisma-compatible',async()=>{
  const repository=await read('backend/src/modules/fiscal/fiscal.repository.ts');
  const locks=repository.split('SELECT pg_advisory_xact_lock(').slice(1);
  assert.equal(locks.length,3);
  for(const lock of locks)assert.match(lock,/^[\s\S]*?\)::text AS "locked"\s*`/);
  assert.match(repository,/hashtextextended\(\$\{\x60\$\{input\.tenantId\}:\$\{input\.ruleKey\}\x60\}, 561\)/);
  assert.match(repository,/hashtextextended\(\$\{input\.tenantId \+ ':' \+ rule\.ruleKey\},561\)/);
});


test('#1414 repeated governed fiscal closes append distinct revisions',async()=>{
  const migration=await read('backend/prisma/migrations/20261209032000_issue_1414_fiscal_close_evidence_revisions/migration.sql');
  const repository=await read('backend/src/modules/fiscal/fiscal.repository.ts');
  const routes=await read('backend/src/modules/fiscal/fiscal.routes.ts');
  assert.match(migration,/ADD COLUMN "closeRevision" integer NOT NULL DEFAULT 1/);
  assert.match(migration,/UNIQUE \("tenantId", "period", "module", "closingPeriodId", "closeRevision"\)/);
  assert.match(migration,/DROP CONSTRAINT "FiscalCloseEvidence_period_once_key"/);
  assert.doesNotMatch(migration,/DELETE FROM|TRUNCATE|DROP TABLE|DROP COLUMN/i);
  const insert=repository.slice(repository.indexOf('export async function persistCloseEvidence'),repository.indexOf('export async function getCloseEvidence'));
  assert.match(insert,/COALESCE\(MAX\("closeRevision"\), 0\) \+ 1/);
  assert.match(insert,/WHERE "tenantId"=\$\{input\.tenantId\} AND "closingPeriodId"=\$\{input\.closingPeriodId\}/);
  assert.doesNotMatch(insert,/ON CONFLICT|UPDATE public\."FiscalCloseEvidence"/);
  assert.match(repository.slice(repository.indexOf('export async function getCloseEvidence')),/ORDER BY "closeRevision" DESC/);
  const close=routes.slice(routes.indexOf("router.post('/close-period'"),routes.indexOf("router.get('/close-period/evidence'"));
  assert.ok(close.indexOf('await lockFiscalPeriodMutation')>=0&&close.indexOf('await persistCloseEvidence')>close.indexOf('await lockFiscalPeriodMutation'));
});
