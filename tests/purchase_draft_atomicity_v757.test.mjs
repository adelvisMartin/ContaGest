import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const service = readFileSync(new URL('../backend/src/modules/purchases/purchase-draft.service.ts', import.meta.url), 'utf8');
const routes = readFileSync(new URL('../backend/src/modules/purchases/purchases.routes.ts', import.meta.url), 'utf8');

test('#757 deletion verifies tenant and authenticated actor before locking the invoice', () => {
  assert.match(service, /if \(!input\.tenantId \|\| !input\.actorId\)/);
  assert.match(service, /SELECT "id" FROM public\."PurchaseInvoice"/);
  assert.match(service, /WHERE "tenantId" = \$\{input\.tenantId\} AND "id" = \$\{input\.purchaseId\}/);
  assert.match(service, /FOR UPDATE/);
  assert.match(service, /if \(!locked\.length\) throw new HttpError\(404/);
});

test('#757 draft delete, audit and response share an interactive transaction', () => {
  const tx = service.indexOf('return prisma.$transaction(async (tx) => {');
  const lock = service.indexOf('FOR UPDATE', tx);
  const loaded = service.indexOf('await tx.purchaseInvoice.findFirst(', lock);
  const status = service.indexOf("purchase.status !== 'draft'", loaded);
  const deleted = service.indexOf('await tx.purchaseInvoice.delete(', status);
  const audit = service.indexOf('await writeAudit({', deleted);
  const auditTx = service.indexOf('}, tx);', audit);
  const returned = service.indexOf('return { deleted: true, id: purchase.id }', auditTx);
  assert.ok(tx >= 0 && lock > tx && loaded > lock && status > loaded &&
    deleted > status && audit > deleted && auditTx > audit && returned > auditTx);
  assert.match(service.slice(audit, auditTx), /userId: input\.actorId/);
  assert.match(service.slice(audit, auditTx), /entityId: purchase\.id/);
  assert.match(service.slice(audit, auditTx), /before: purchase/);
});

test('#757 HTTP route delegates financial mutation; preserves old response and permissions', () => {
  assert.match(routes, /router\.use\(requireTenant, requirePermission\('purchases\.manage'\)\)/);
  const start = routes.indexOf("router.delete('/:id'");
  assert.ok(start >= 0);
  const endpoint = routes.slice(start, routes.indexOf('export default router;', start));
  assert.match(endpoint, /await deletePurchaseDraft\(\{/);
  assert.match(endpoint, /tenantId: ctx\.tenantId/);
  assert.match(endpoint, /actorId: requireActor\(ctx\)/);
  assert.match(endpoint, /purchaseId: req\.params\.id/);
  assert.match(endpoint, /ok\(res, result\)/);
  assert.doesNotMatch(endpoint, /prisma\.|await writeAudit\(|purchaseInvoice\.delete/);
});

test('#757 public issued cancellation remains on its existing reversible route', () => {
  assert.match(routes, /router\.patch\('\/:id\/cancel', validateBody\(cancellationSchema\)/);
  assert.match(routes, /await assertPeriodOpen\(ctx\.tenantId, reversalFiscalPeriod, tx\)/);
  assert.match(routes, /await copyLedgerLineSnapshotsForReversal\(/);
  assert.match(routes, /if \(purchase\.status === 'draft'\) throw new HttpError\(409/);
});

test('#757 PG17 audit-failure probe is scoped to disposable tenant, cleans trigger and checks rollback', () => {
  const qa = readFileSync(new URL('../qa/purchase-draft-atomic-v757.test.ts', import.meta.url), 'utf8');
  assert.match(qa, /createRealBackendHarness\(\)/);
  assert.match(qa, /LANGUAGE plpgsql AS \$\$/);
  assert.match(qa, /END;\s*\$\$`\);/);
  assert.match(qa, /DROP TRIGGER IF EXISTS/);
  assert.match(qa, /DROP FUNCTION IF EXISTS/);
  assert.doesNotMatch(qa, /auditLog\.deleteMany/, 'Append-only audits must survive disposable QA cleanup');
  assert.match(qa, /await h\.status\(.*500.*DELETE/);
  assert.match(qa, /purchaseInvoiceLine\.count/);
  assert.match(qa, /foreign tenant draft is not exposed or deleted/);
});

test('#757 purchase creation revalidates supplier/product references in the financial transaction',()=>{
  assert.match(routes, /import \{ validateTenantMutationReferences \} from '\.\.\/\.\.\/shared\/middleware\/tenant-reference-guard\.js'/);
  const start=routes.indexOf("router.post('/', validateBody(purchaseSchema)");
  const end=routes.indexOf("router.patch('/:id/cancel'",start);
  assert.ok(start>=0&&end>start);
  const create=routes.slice(start,end);
  const command=create.indexOf("}, async (tx) => {");
  const check=create.indexOf("await validateTenantMutationReferences(tx, ctx.tenantId, '/purchases', req.body);",command);
  const insert=create.indexOf('await tx.purchaseInvoice.create(',command);
  const ledger=create.indexOf('await tx.ledgerEntry.create(',command);
  assert.ok(command>=0&&check>command&&insert>check&&ledger>insert);
  assert.doesNotMatch(create.slice(command,insert),/await prisma\.supplier\.create|await prisma\.product\.create/);
});


test('#1415 purchase creation and business audit commit together without duplicate create on replay',()=>{
  const create=routes.slice(routes.indexOf("router.post('/', validateBody(purchaseSchema)"),routes.indexOf("router.patch('/:id/cancel'"));
  const command=create.indexOf('}, async (tx) => {');
  const insert=create.indexOf('await tx.purchaseInvoice.create(',command);
  const audit=create.indexOf('await writeAudit({',insert);
  const auditTx=create.indexOf('}, tx);',audit);
  const returned=create.indexOf("return { data, resourceType: 'PurchaseInvoice', resourceId: purchase.id };",auditTx);
  const response=create.indexOf("res.setHeader('Idempotency-Replayed'",returned);
  assert.ok(command>=0&&insert>command&&audit>insert&&auditTx>audit&&returned>auditTx&&response>returned);
  assert.match(create.slice(audit,auditTx),/action: 'create'/);
  assert.match(create.slice(audit,auditTx),/entityId: purchase\.id/);
  assert.match(create.slice(audit,auditTx),/after: JSON\.parse\(JSON\.stringify\(data\)\)/);
  assert.doesNotMatch(create.slice(response),/action: 'create'/);
  assert.match(create.slice(response),/if \(execution\.replayed\)/);
});
