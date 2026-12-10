import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const read = (pathInRepo) => fs.readFileSync(path.join(ROOT, pathInRepo), 'utf8');
const policyUrl = pathToFileURL(path.join(ROOT, 'backend/src/modules/crud-policy.ts')).href;

// Execute the actual dependency-free TypeScript policy, not a JS reimplementation.
// Node 22's strip-types flag is intentional: the repository engine is Node 22.
function executePolicy(cases) {
  const source = `
    import * as policy from ${JSON.stringify(policyUrl)};
    const cases = ${JSON.stringify(cases)};
    const results = cases.map(({ fn, args }) => {
      try {
        const value = policy[fn](...args);
        return { ok: true, value: value ?? null };
      } catch (error) {
        return { ok: false, name: error.name, status: error.status, message: error.message };
      }
    });
    process.stdout.write(JSON.stringify(results));
  `;
  const result = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', '--input-type=module', '-e', source], {
    cwd: ROOT, encoding: 'utf8', timeout: 10_000
  });
  assert.equal(result.status, 0, `Policy module failed: ${result.stderr || result.stdout}`);
  return JSON.parse(result.stdout);
}

test('#638: create/update field allowlists reject tenant, system and mass-assignment attributes', () => {
  const cases = [
    { fn: 'assertCrudMutationFields', args: ['client', 'create', { rif: 'J12345678', name: 'Cliente' }] },
    { fn: 'assertCrudMutationFields', args: ['supplier', 'update', { retentionProfile: 'ordinary' }] },
    { fn: 'assertCrudMutationFields', args: ['product', 'update', { price: '10.00' }] },
    { fn: 'assertCrudMutationFields', args: ['bankAccount', 'create', { bankName: 'Banco', accountNo: '1234' }] },
    { fn: 'assertCrudMutationFields', args: ['taxPeriod', 'create', { period: '2026-10' }] },
    { fn: 'assertCrudMutationFields', args: ['client', 'create', { name: 'Cliente', tenantId: 'OTHER' }] },
    { fn: 'assertCrudMutationFields', args: ['supplier', 'update', { id: 'other-uuid' }] },
    { fn: 'assertCrudMutationFields', args: ['product', 'update', { stock: 999, reserved: -2 }] },
    { fn: 'assertCrudMutationFields', args: ['bankAccount', 'update', { balance: 1000000 }] },
    { fn: 'assertCrudMutationFields', args: ['taxPeriod', 'create', { period: '2026-10', status: 'closed' }] },
    { fn: 'assertCrudMutationFields', args: ['client', 'create', { name: 'Cliente', createdAt: 'yesterday' }] },
    { fn: 'assertCrudMutationFields', args: ['client', 'update', { userId: 'superuser' }] },
    { fn: 'assertCrudMutationFields', args: ['supplier', 'update', { role: 'admin' }] },
    { fn: 'assertCrudMutationFields', args: ['client', 'update', { rif: 'J9999999' }] },
    { fn: 'assertCrudMutationFields', args: ['supplier', 'update', { rif: 'J8888888' }] },
    { fn: 'assertCrudMutationFields', args: ['bankAccount', 'update', { currency: 'USD' }] },
    { fn: 'assertCrudMutationFields', args: ['client', 'update', {}] },
    { fn: 'assertCrudMutationFields', args: ['client', 'create', []] },
    { fn: 'assertCrudMutationFields', args: ['client', 'create', null] }
  ];
  const results = executePolicy(cases);
  results.slice(0, 5).forEach((value) => assert.equal(value.ok, true, JSON.stringify(value)));
  results.slice(5).forEach((value) => {
    assert.equal(value.ok, false);
    assert.equal(value.status, 422);
    assert.doesNotMatch(value.message, /OTHER|superuser|yesterday/);
  });
});

test('#638: financial lifecycle cannot be mutated through the generic router', () => {
  const cases = [
    { fn: 'assertCrudOperation', args: ['taxPeriod', 'update'] },
    { fn: 'assertCrudOperation', args: ['taxPeriod', 'delete'] },
    { fn: 'assertCrudOperation', args: ['bankAccount', 'delete'] },
    { fn: 'assertCrudOperation', args: ['product', 'delete'] }
  ];
  const results = executePolicy(cases);
  assert.deepEqual(results.slice(0, 3).map(({ status }) => status), [405, 405, 405]);
  assert.equal(results[3].ok, true);
});

test('#638: list pagination remains bounded and unknown sort/filter is refused', () => {
  const cases = [
    { fn: 'parseCrudListWindow', args: [{}] },
    { fn: 'parseCrudListWindow', args: [{ take: '900000', skip: '-5', q: 'Cliente' }] },
    { fn: 'parseCrudListWindow', args: [{ take: 'invalid', skip: 'invalid' }] },
    { fn: 'parseCrudListWindow', args: [{ take: '', skip: 0 }] },
    { fn: 'parseCrudListWindow', args: [{ take: '1e3' }] },
    { fn: 'parseCrudListWindow', args: [{ take: 1.5 }] },
    { fn: 'parseCrudListWindow', args: [{ skip: '12oops' }] },
    { fn: 'parseCrudListWindow', args: [{ sort: 'tenantId' }] },
    { fn: 'parseCrudListWindow', args: [{ filter: { OR: [{ tenantId: 'OTHER' }] } }] },
    { fn: 'parseCrudListWindow', args: [{ tenantId: 'OTHER' }] },
    { fn: 'parseCrudListWindow', args: [{ take: ['500'] }] },
    { fn: 'parseCrudSearchText', args: [{ q: '   Ana  ' }] },
    { fn: 'parseCrudSearchText', args: [{ q: ['Ana'] }] },
    { fn: 'parseCrudSearchText', args: [{ q: 'a'.repeat(161) }] }
  ];
  const results = executePolicy(cases);
  assert.deepEqual(results[0].value, { take: 100, skip: 0 });
  assert.deepEqual(results[1].value, { take: 500, skip: 0 });
  results.slice(2, 11).forEach((value) => {
    assert.equal(value.ok, false);
    assert.equal(value.status, 422);
  });
  assert.equal(results[11].value, 'Ana');
  results.slice(12).forEach((value) => assert.equal(value.status, 422));
});

test('#638: CRUD route ids reject array and non-string route parameters', () => {
  const cases = [
    { fn: 'parseCrudRouteId', args: ['client-1'] },
    { fn: 'parseCrudRouteId', args: [['client-1']] },
    { fn: 'parseCrudRouteId', args: [null] },
    { fn: 'parseCrudRouteId', args: [123] },
    { fn: 'parseCrudRouteId', args: [''] },
    { fn: 'parseCrudRouteId', args: ['   '] },
    { fn: 'parseCrudRouteId', args: ['\u0000'] },
    { fn: 'parseCrudRouteId', args: [' x '] },
    { fn: 'parseCrudRouteId', args: ['x'.repeat(256)] }
  ];
  const results = executePolicy(cases);
  assert.deepEqual(results[0], { ok: true, value: 'client-1' });
  for (const row of results.slice(1)) {
    assert.equal(row.ok, false);
    assert.equal(row.status, 422);
  }
});

test('#638: router has one bounded delegate authority, strict Zod and tenant scoped writes', () => {
  const factory = read('backend/src/modules/crud.factory.ts');
  const manifest = read('backend/src/modules/route-manifest.ts');
  const policy = read('backend/src/modules/crud-policy.ts');
  assert.doesNotMatch(factory, /as any|tenantScoped\s*\?/);
  assert.doesNotMatch(manifest, /model:'(?:client|supplier|product|bankAccount|taxPeriod)' as any/);
  // One client router is now registered through a named constant while the
  // other four remain inline. Count model delegates, not incidental layout.
  const crudModels=[...manifest.matchAll(/createCrudRouter\(\{\s*model:'(client|supplier|product|bankAccount|taxPeriod)'/g)].map((match)=>match[1]);
  assert.equal(crudModels.length, 5);
  assert.deepEqual([...new Set(crudModels)].sort(), ['bankAccount','client','product','supplier','taxPeriod']);
  assert.match(factory, /schema\.strict\(\)/);
  assert.match(factory, /schema\.partial\(\)\.strict\(\)/);
  assert.match(factory, /data: \{ \.\.\.req\.body, tenantId: ctx\.tenantId \}/);
  assert.match(factory, /const where = \{ id: parseCrudRouteId\(req\.params\.id\), tenantId: ctx\.tenantId \};/);
  assert.match(factory, /delegate\.update\(\{ where, data: req\.body \}\)/);
  assert.match(factory, /delegate\.delete\(\{ where \}\)/);
  assert.match(factory, /requireTenant, requirePermission\(options\.permission\)/);
  assert.match(policy, /NON_DELETABLE_MODELS/);
  assert.match(policy, /CRUD_SEARCH_FIELDS/);
});


test('#638: runtime caller cannot bypass typed model or operation allowlists', () => {
  const cases = [
    { fn: 'assertCrudOperation', args: ['unknown', 'create'] },
    { fn: 'assertCrudOperation', args: ['__proto__', 'update'] },
    { fn: 'assertCrudOperation', args: ['constructor', 'delete'] },
    { fn: 'assertCrudOperation', args: ['client', 'bulkDelete'] },
    { fn: 'assertCrudMutationFields', args: ['unknown', 'create', { name:'fake' }] },
    { fn: 'assertCrudMutationFields', args: ['client', 'patch', { name:'fake' }] },
    { fn: 'parseCrudListWindow', args: [null] },
    { fn: 'parseCrudListWindow', args: [[]] },
    { fn: 'parseCrudListWindow', args: ['take=25'] },
    { fn: 'assertCrudOperation', args: ['client', 'create'] }
  ];
  const results=executePolicy(cases);
  for (const row of results.slice(0, 9)) {
    assert.equal(row.ok, false);
    assert.equal(row.name, 'CrudPolicyError');
    assert.equal(row.status, 422);
    assert.doesNotMatch(row.message, /unknown|bulkDelete|constructor/);
  }
  assert.equal(results[9].ok,true);
});


test('#638: runtime registration must bind each model to its canonical permission and audit entity', () => {
  const cases = [
    { fn:'assertCrudRouterAuthority', args:['client','client','clients.manage'] },
    { fn:'assertCrudRouterAuthority', args:['supplier','supplier','purchases.manage'] },
    { fn:'assertCrudRouterAuthority', args:['product','product','inventory.manage'] },
    { fn:'assertCrudRouterAuthority', args:['bankAccount','bankAccount','banking.manage'] },
    { fn:'assertCrudRouterAuthority', args:['taxPeriod','taxPeriod','taxes.export'] },
    { fn:'assertCrudRouterAuthority', args:['bankAccount','bankAccount','clients.manage'] },
    { fn:'assertCrudRouterAuthority', args:['client','supplier','clients.manage'] },
    { fn:'assertCrudRouterAuthority', args:['taxPeriod','taxPeriod','banking.manage'] },
    { fn:'assertCrudRouterAuthority', args:['constructor','client','clients.manage'] },
    { fn:'assertCrudRouterAuthority', args:['__proto__','client','clients.manage'] }
  ];
  const results=executePolicy(cases);
  results.slice(0,5).forEach(row=>assert.equal(row.ok,true,JSON.stringify(row)));
  results.slice(5).forEach(row=>{
    assert.equal(row.ok,false,JSON.stringify(row));
    assert.equal(row.status,422);
    assert.doesNotMatch(row.message,/banking.manage|clients.manage|supplier/);
  });
});

test('#638: registration type safety and runtime authority gate cannot be bypassed by an alternate route manifest',()=>{
  const factory=read('backend/src/modules/crud.factory.ts');
  const policy=read('backend/src/modules/crud-policy.ts');
  const manifest=read('backend/src/modules/route-manifest.ts');
  assert.match(factory,/type CrudSchemaByModel =/);
  assert.match(factory,/schema: CrudSchemaByModel\[M\]/);
  assert.match(factory,/assertCrudRouterAuthority\(options.model, options.entity, options.permission\)/);
  assert.match(policy,/CRUD_ROUTER_AUTHORITY/);
  for(const model of ['client','supplier','product','bankAccount','taxPeriod']){
    assert.match(manifest,new RegExp("model:'"+model+"'"));
  }
});


test('#638/#1289: every legacy CRUD mutation and audit are one database transaction', () => {
  const factory = read('backend/src/modules/crud.factory.ts');
  const audit = read('backend/src/shared/services/audit.service.ts');
  const handlers = [
    { start: "  router.post('/',", end: "  router.put('/:id',", action: 'create' },
    { start: "  router.put('/:id',", end: "  router.delete('/:id',", action: 'update' },
    { start: "  router.delete('/:id',", end: '  return router;', action: 'delete' }
  ];
  for (const { start, end, action } of handlers) {
    const from = factory.indexOf(start);
    const until = factory.indexOf(end, from + start.length);
    assert.ok(from >= 0 && until > from, action + ': CRUD handler not found');
    const block = factory.slice(from, until);
    assert.match(block, /prisma\.\$transaction\(async \(tx\) => \{/,
      action + ': mutation must be transactional');
    assert.match(block, /getDelegate\(tx\)/, action + ': mutation must use tx delegate');
    assert.match(block, /await writeAudit\(\{[\s\S]*?\}, tx\)/,
      action + ': audit must run on the same transaction');
    assert.ok(block.includes("action: '" + action + "'"), action + ': audit event action mismatch');
    assert.ok(block.indexOf('await writeAudit(') < block.indexOf('return ' + (
      action === 'create' ? 'created' : action === 'update' ? 'updated' : 'deleted') + ';'),
      action + ': audit must complete before committing');
    assert.doesNotMatch(block, /\.catch\(\(\) => null\)/, action + ': no swallowed audit errors');
  }
  assert.match(audit, /\(tx \?\? prisma\)\.auditLog\.create\(/);
  assert.match(audit, /return tx \? operation : operation\.catch\(\(\) => null\)/);
  assert.match(audit, /if \(tx\) throw new Error\('AUDIT_TRANSACTION_TENANT_REQUIRED'\)/,
    'transaction-bound audit must reject missing tenant instead of silently returning null');
  assert.match(factory, /const where = \{ id: parseCrudRouteId\(req\.params\.id\), tenantId: ctx\.tenantId \};/);
  assert.equal((factory.match(/prisma\.\$transaction\(async \(tx\) => \{/g) || []).length, 3);
});


test('#1288: real API regression harness refuses shared databases before opening sessions', () => {
  const source = read('qa/support/real-backend-harness.ts');
  const policy = read('qa/support/disposable-database-guard-v1288.mjs');
  assert.match(source, /import \{ randomBytes, randomUUID \} from 'node:crypto'/);
  assert.match(source, /assertQaDisposableDatabaseConfig\(process\.env,options\.approvedDatabaseNames\)/);
  assert.match(source, /SELECT current_database\(\) AS name/);
  assert.match(source, /QA_EPHEMERAL_DATABASE_REQUIRED/);
  assert.match(policy, /DATABASE_RUNTIME_URL/);
  assert.match(policy, /DIRECT_DATABASE_URL/);
  assert.match(policy, /\(\?:_e2e\|_drill\|_restore\)\$/);
  const guard = source.indexOf('const expectedDatabase=assertQaDisposableDatabaseConfig(process.env,options.approvedDatabaseNames)');
  const firstFixture = source.indexOf('prisma.tenant.findUnique');
  assert.ok(guard > 0 && firstFixture > guard,
    'fail-closed database guard must precede all fixture tenant/session writes');
  const signingBlock = source.slice(source.indexOf('  let token:string;'), source.indexOf('  let server:'));
  assert.match(signingBlock, /try \{[\s\S]*await issueSessionTokenFor\(admin\)/);
  assert.match(signingBlock, /catch \(error\) \{[\s\S]*await cleanupFixtureSessions\(\)/,
    'server session must be cleaned if token signing fails before Express starts');
});

test('#985/#1289 CI PostgreSQL and Quality Gate never mislabel merge-commit evidence as PR HEAD', () => {
  const quality = read('.github/workflows/pr-quality-gate-v1.yml');
  const commercial = read('.github/workflows/e2e-commercial-v23.yml');
  const pinned = 'ref: ${{ env.CANDIDATE_SHA }}';
  const checkoutAssertion = 'test "$(git rev-parse HEAD)" = "$CANDIDATE_SHA"';
  assert.equal(quality.split(pinned).length - 1, 4,
    'static, PG, browser and security must all check out the PR HEAD');
  assert.equal(quality.split('name: Verify exact checked-out candidate').length - 1, 4);
  assert.ok(quality.includes(checkoutAssertion));
  assert.ok(commercial.includes(pinned));
  assert.ok(commercial.includes(checkoutAssertion));
  assert.match(commercial, /e2e-commercial-v23-provenance\.txt/);
  assert.match(commercial, /postgres:17-alpine/);
});
