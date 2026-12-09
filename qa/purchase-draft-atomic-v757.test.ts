import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createRealBackendHarness } from './support/real-backend-harness.ts';

const RUN = 'QA757-' + randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase();

test('#757 draft deletion is atomic, audited and tenant-scoped in disposable PostgreSQL', async (t) => {
  const h = await createRealBackendHarness();
  const invoiceIds: string[] = [];
  let otherTenantId: string | null = null;

  t.after(async () => {
    try {
      // PostgreSQL intentionally forbids generic AuditLog deletion.
      // Preserve forensic records; the guarded _e2e database is disposable.
      await h.prisma.purchaseInvoice.deleteMany({
        where: { tenantId: h.tenant.id, id: { in: invoiceIds } },
      });
      if (otherTenantId) await h.prisma.tenant.delete({ where: { id: otherTenantId } });
    } finally {
      await h.close();
    }
  });

  async function draft(label: string) {
    const purchase = await h.ok('/purchases', {
      method: 'POST',
      body: JSON.stringify({
        number: `${RUN}-${label}`, fiscalPeriod: '2097-07', status: 'draft',
        lines: [{ description: `${RUN} test`, quantity: '1.000', unitCost: '17.25', taxRate: '0' }],
      }),
    }) as { id: string; status: string };
    invoiceIds.push(purchase.id);
    assert.equal(purchase.status, 'draft');
    assert.equal(await h.prisma.ledgerEntry.count({
      where: { tenantId: h.tenant.id, source: 'purchase', sourceId: purchase.id },
    }), 0, 'Draft creation must not post AP/GL');
    return purchase;
  }

  await t.test('purchase create audit failure rolls back and retry persists one invoice and one audit', async () => {
    const number=`${RUN}-CREATE-AUDIT`;
    const guard='qa757_create_'+randomUUID().replaceAll('-','');
    assert.match(guard,/^qa757_create_[a-f0-9]{32}$/);
    assert.match(number,/^QA757-[A-F0-9]{20}-CREATE-AUDIT$/);
    assert.match(h.tenant.id,/^[a-f0-9-]{36}$/i);
    const request={
      method:'POST',headers:{'Idempotency-Key':`${RUN}-create-audit`},
      body:JSON.stringify({number,fiscalPeriod:'2097-07',status:'draft',
        lines:[{description:'QA atomic purchase',quantity:'1.000',unitCost:'17.25',taxRate:'0'}]})
    };
    try {
      await h.prisma.$executeRawUnsafe(`
        CREATE FUNCTION public."${guard}"() RETURNS trigger LANGUAGE plpgsql AS $qa757$
        BEGIN
          IF NEW."tenantId"='${h.tenant.id}' AND NEW."entity"='PurchaseInvoice'
            AND NEW."action"='create' AND NEW."after"->>'number'='${number}'
          THEN RAISE EXCEPTION 'QA757_CREATE_AUDIT_FAILURE';
          END IF;
          RETURN NEW;
        END;
        $qa757import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createRealBackendHarness } from './support/real-backend-harness.ts';

const RUN = 'QA757-' + randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase();

test('#757 draft deletion is atomic, audited and tenant-scoped in disposable PostgreSQL', async (t) => {
  const h = await createRealBackendHarness();
  const invoiceIds: string[] = [];
  let otherTenantId: string | null = null;

  t.after(async () => {
    try {
      // PostgreSQL intentionally forbids generic AuditLog deletion.
      // Preserve forensic records; the guarded _e2e database is disposable.
      await h.prisma.purchaseInvoice.deleteMany({
        where: { tenantId: h.tenant.id, id: { in: invoiceIds } },
      });
      if (otherTenantId) await h.prisma.tenant.delete({ where: { id: otherTenantId } });
    } finally {
      await h.close();
    }
  });

  async function draft(label: string) {
    const purchase = await h.ok('/purchases', {
      method: 'POST',
      body: JSON.stringify({
        number: `${RUN}-${label}`, fiscalPeriod: '2097-07', status: 'draft',
        lines: [{ description: `${RUN} test`, quantity: '1.000', unitCost: '17.25', taxRate: '0' }],
      }),
    }) as { id: string; status: string };
    invoiceIds.push(purchase.id);
    assert.equal(purchase.status, 'draft');
    assert.equal(await h.prisma.ledgerEntry.count({
      where: { tenantId: h.tenant.id, source: 'purchase', sourceId: purchase.id },
    }), 0, 'Draft creation must not post AP/GL');
    return purchase;
  }

  await t.test('purchase create audit failure rolls back and retry persists one invoice and one audit', async () => {
    const number=`${RUN}-CREATE-AUDIT`;
    const guard='qa757_create_'+randomUUID().replaceAll('-','');
    assert.match(guard,/^qa757_create_[a-f0-9]{32}$/);
    assert.match(number,/^QA757-[A-F0-9]{20}-CREATE-AUDIT$/);
    assert.match(h.tenant.id,/^[a-f0-9-]{36}$/i);
    const request={
      method:'POST',headers:{'Idempotency-Key':`${RUN}-create-audit`},
      body:JSON.stringify({number,fiscalPeriod:'2097-07',status:'draft',
        lines:[{description:'QA atomic purchase',quantity:'1.000',unitCost:'17.25',taxRate:'0'}]})
    };
    try {
      await h.prisma.$executeRawUnsafe(`
        CREATE FUNCTION public."${guard}"() RETURNS trigger LANGUAGE plpgsql AS $qa757$
        BEGIN
          IF NEW."tenantId"='${h.tenant.id}' AND NEW."entity"='PurchaseInvoice'
            AND NEW."action"='create' AND NEW."after"->>'number'='${number}'
          THEN RAISE EXCEPTION 'QA757_CREATE_AUDIT_FAILURE';
          END IF;
          RETURN NEW;
        END;
);
      await h.prisma.$executeRawUnsafe(`
        CREATE TRIGGER "${guard}" BEFORE INSERT ON public."AuditLog"
        FOR EACH ROW EXECUTE FUNCTION public."${guard}"()`);
      await h.status('/purchases',500,request);
    } finally {
      await h.prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${guard}" ON public."AuditLog"`);
      await h.prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${guard}"()`);
      const unexpected=await h.prisma.purchaseInvoice.findMany({where:{tenantId:h.tenant.id,number},select:{id:true}});
      invoiceIds.push(...unexpected.map(row=>row.id));
    }
    assert.equal(await h.prisma.purchaseInvoice.count({where:{tenantId:h.tenant.id,number}}),0);
    const created=await h.ok('/purchases',request);
    invoiceIds.push(created.id);
    const replay=await h.ok('/purchases',request);
    assert.equal(replay.id,created.id);
    assert.equal(await h.prisma.purchaseInvoice.count({where:{tenantId:h.tenant.id,number}}),1);
    const audits=await h.prisma.auditLog.findMany({where:{tenantId:h.tenant.id,entity:'PurchaseInvoice',entityId:created.id,action:'create'}});
    assert.equal(audits.length,1);
    assert.equal(audits[0].userId,h.admin.id);
    assert.equal(await h.prisma.ledgerEntry.count({where:{tenantId:h.tenant.id,source:'purchase',sourceId:created.id}}),0);
  });

  await t.test('success deletes only the draft and persists exactly one actor audit', async () => {
    const purchase = await draft('SUCCESS');
    const result = await h.ok(`/purchases/${purchase.id}`, { method: 'DELETE' }) as { deleted: boolean; id: string };
    assert.deepEqual(result, { deleted: true, id: purchase.id });
    assert.equal(await h.prisma.purchaseInvoice.count({ where: { id: purchase.id, tenantId: h.tenant.id } }), 0);
    const audit = await h.prisma.auditLog.findMany({
      where: { tenantId: h.tenant.id, entity: 'PurchaseInvoice', entityId: purchase.id, action: 'delete-draft' },
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].userId, h.admin.id);
    assert.equal((audit[0].before as { id?: string } | null)?.id, purchase.id);
  });

  await t.test('forced audit failure rolls back the invoice deletion and line cascades', async () => {
    const purchase = await draft('AUDIT-ROLLBACK');
    const guard = 'qa757_' + randomUUID().replaceAll('-', '');
    // Constructed exclusively from random UUIDs and ids issued by the QA
    // database; this trigger is never created outside the guarded _e2e DB.
    assert.match(guard, /^qa757_[a-f0-9]{32}$/);
    assert.match(purchase.id, /^[a-f0-9-]{36}$/i);
    assert.match(h.tenant.id, /^[a-f0-9-]{36}$/i);
    try {
      await h.prisma.$executeRawUnsafe(`
        CREATE FUNCTION public."${guard}"() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW."tenantId"='${h.tenant.id}'
            AND NEW."entityId"='${purchase.id}'
            AND NEW."action"='delete-draft'
          THEN RAISE EXCEPTION 'QA757_AUDIT_FAILURE';
          END IF;
          RETURN NEW;
        END;
        $$`);
      await h.prisma.$executeRawUnsafe(`
        CREATE TRIGGER "${guard}" BEFORE INSERT ON public."AuditLog"
        FOR EACH ROW EXECUTE FUNCTION public."${guard}"()`);
      await h.status(`/purchases/${purchase.id}`, 500, { method: 'DELETE' });
    } finally {
      await h.prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${guard}" ON public."AuditLog"`);
      await h.prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${guard}"()`);
    }
    assert.equal(await h.prisma.purchaseInvoice.count({
      where: { id: purchase.id, tenantId: h.tenant.id },
    }), 1, 'Audit failure must roll back the draft deletion');
    assert.equal(await h.prisma.purchaseInvoiceLine.count({ where: { invoiceId: purchase.id } }), 1,
      'Failed deletion must not cascade into invoice lines');
    assert.equal(await h.prisma.auditLog.count({
      where: { tenantId: h.tenant.id, entityId: purchase.id, action: 'delete-draft' },
    }), 0);
    await h.ok(`/purchases/${purchase.id}`, { method: 'DELETE' });
  });


  await t.test('purchase creation rejects cross-tenant supplier and products without invoice or ledger side effects', async () => {
    const foreign = await h.prisma.tenant.create({
      data: { rif: `${RUN}-REF-TB`, name: `${RUN} reference tenant`, legalName: 'QA isolated tenant' },
    });
    try {
      const supplier = await h.prisma.supplier.create({
        data: { tenantId: foreign.id, rif: `${RUN}-SUP`, name: 'QA foreign supplier' },
      });
      const product = await h.prisma.product.create({
        data: { tenantId: foreign.id, sku: `${RUN}-SKU`, name: 'QA foreign product' },
      });
      const rows = [
        { suffix: 'SUPPLIER', supplierId: supplier.id, productId: undefined },
        { suffix: 'PRODUCT', supplierId: undefined, productId: product.id },
      ];
      // Other suites on the same disposable database may already have posted
      // purchases. Preserve their exact effects; do not assume an empty ledger.
      const ledgerBefore=await h.prisma.ledgerEntry.findMany({
        where:{tenantId:h.tenant.id,source:'purchase'},
        select:{id:true,sourceId:true,posted:true},orderBy:{id:'asc'}
      });
      for (const row of rows) {
        const number = `${RUN}-REF-${row.suffix}`;
        await h.status('/purchases', 409, {
          method: 'POST',
          body: JSON.stringify({
            number, fiscalPeriod: '2097-07', status: 'draft',
            ...(row.supplierId ? { supplierId: row.supplierId } : {}),
            lines: [{ description: 'QA cross-tenant reference', quantity: '1.000', unitCost: '17.25', taxRate: '0',
              ...(row.productId ? { productId: row.productId } : {}) }],
          }),
        });
        assert.equal(await h.prisma.purchaseInvoice.count({
          where: { tenantId: h.tenant.id, number },
        }), 0, 'A rejected reference cannot leave a PurchaseInvoice');
        const ledgerAfter=await h.prisma.ledgerEntry.findMany({
          where:{tenantId:h.tenant.id,source:'purchase'},
          select:{id:true,sourceId:true,posted:true},orderBy:{id:'asc'}
        });
        assert.deepEqual(ledgerAfter,ledgerBefore,'A rejected draft must not change existing purchase ledger effects');
      }
    } finally {
      // #856 product creation provisions a price catalog. Clean only this
      // disposable tenant's generated rows before removing the fixture.
      await h.prisma.$transaction(async tx=>{
        await tx.$executeRaw`DELETE FROM public."PriceEntry" WHERE "tenantId"=${foreign.id}`;
        await tx.$executeRaw`DELETE FROM public."PriceBook" WHERE "tenantId"=${foreign.id}`;
        await tx.product.deleteMany({where:{tenantId:foreign.id}});
        await tx.supplier.deleteMany({where:{tenantId:foreign.id}});
        await tx.tenant.delete({where:{id:foreign.id}});
      });
    }
  });

  await t.test('foreign tenant draft is not exposed or deleted', async () => {
    const tenant = await h.prisma.tenant.create({
      data: { rif: `${RUN}-TENANT-B`, name: `${RUN} tenant B`, legalName: 'QA isolated tenant' },
    });
    otherTenantId = tenant.id;
    const purchase = await h.prisma.purchaseInvoice.create({
      data: {
        tenantId: tenant.id, number: `${RUN}-FOREIGN`, fiscalPeriod: '2097-07', status: 'draft',
        lines: { create: [{ description: 'QA isolated supplier invoice', quantity: '1.000',
          unitCost: '1.00', taxRate: '0', total: '1.00' }] },
      },
    });
    await h.status(`/purchases/${purchase.id}`, 404, { method: 'DELETE' });
    assert.equal(await h.prisma.purchaseInvoice.count({
      where: { id: purchase.id, tenantId: tenant.id },
    }), 1, 'Tenant A must never delete tenant B draft');
  });

  await t.test('missing draft returns 404 without audit side effect', async () => {
    const unknown = randomUUID();
    await h.status(`/purchases/${unknown}`, 404, { method: 'DELETE' });
    assert.equal(await h.prisma.auditLog.count({
      where: { tenantId: h.tenant.id, entity: 'PurchaseInvoice', entityId: unknown, action: 'delete-draft' },
    }), 0);
  });
});
