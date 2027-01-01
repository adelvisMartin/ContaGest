import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealBackendHarness, acceptCurrentLegalForSyntheticQaActor } from './support/real-backend-harness.ts';
import { randomUUID } from 'node:crypto';
import { runWithRuntimeTenant } from '../backend/src/database/runtime-tenant-context.ts';
import { updateDraftLedgerEntry } from '../backend/src/modules/accounting/accounting.service.ts';
import { prepareQaManualPostingAccounts, prepareQaSemanticPosting } from './support/semantic-posting-fixture.ts';

const RUN = `QA91-${Date.now().toString(36).toUpperCase()}`;
const PERIOD_MANUAL = '2097-01';
const PERIOD_REVERSE = '2097-02';
const PERIOD_SALE = '2097-03';
const PERIOD_SALE_REVERSE = '2097-04';
const PERIOD_PURCHASE = '2097-05';
const PERIOD_PURCHASE_REVERSE = '2097-06';
const PERIOD_CLOSED = '2097-12';

function snapshotLines(entry: any) {
  return (entry?.lines || [])
    .map((line: any) => ({
      accountCode: line.accountCode,
      accountName: line.accountName,
      debit: line.debit.toFixed(2),
      credit: line.credit.toFixed(2),
      currency: line.currency,
      exchangeRate: line.exchangeRate.toFixed(4)
    }))
    .sort((a: any, b: any) => a.accountCode.localeCompare(b.accountCode));
}

function assertExactReversal(original: any, reversal: any) {
  assert.ok(original?.lines?.length, 'Original ledger has no lines');
  assert.ok(reversal?.lines?.length, 'Reversal ledger has no lines');
  assert.equal(reversal.lines.length, original.lines.length, 'Reversal line count differs from original');
  for (const originalLine of original.lines) {
    const reversedLine = reversal.lines.find((line: any) => line.accountCode === originalLine.accountCode);
    assert.ok(reversedLine, `Missing reversal line for ${originalLine.accountCode}`);
    assert.equal(reversedLine.debit.toFixed(2), originalLine.credit.toFixed(2));
    assert.equal(reversedLine.credit.toFixed(2), originalLine.debit.toFixed(2));
    assert.equal(reversedLine.currency, originalLine.currency);
    assert.equal(reversedLine.exchangeRate.toFixed(4), originalLine.exchangeRate.toFixed(4));
  }
}

test('issue #91 ledger lifecycle is immutable, reversible and tenant-scoped on real PostgreSQL', async (t) => {
  const h = await createRealBackendHarness();
  t.after(async () => h.close());
  await prepareQaSemanticPosting(h);
  await prepareQaManualPostingAccounts(h, [
    ...['D','TMPD','FD','CLOSED.D','RCD','BD'].map(part => ({code:`${RUN}.${part}`,nature:'debit' as const})),
    ...['C','TMPC','FC','CLOSED.C','RCC','BC'].map(part => ({code:`${RUN}.${part}`,nature:'credit' as const})),
  ]);

  const database = await h.prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  assert.equal(database[0]?.name, 'contagest_ledger_v91_api_e2e', 'Issue #91 requires the isolated cloned API database');

  let manualPostedId = '';
  let manualReversalId = '';

  await t.test('manual DRAFT can be edited, does not affect trial balance, then posts exactly once', async () => {
    const draft = await h.ok('/accounting/entries', {
      method: 'POST',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_MANUAL,
        description: `${RUN} manual draft`,
        source: 'manual',
        lines: [
          { accountCode: `${RUN}.D`, accountName: 'QA debit', debit: '0.30', currency: 'USD', exchangeRate: '36.1234' },
          { accountCode: `${RUN}.C`, accountName: 'QA credit', credit: '0.30', currency: 'USD', exchangeRate: '36.1234' }
        ]
      })
    });
    assert.equal(draft.posted, false);
    assert.equal(draft.postedAt, null);
    assert.equal(draft.postedBy, null);
    const createdAudits = await h.prisma.auditLog.findMany({
      where: { tenantId: h.tenant.id, action: 'ledger.entry.created',
        entity: 'LedgerEntry', entityId: draft.id }
    });
    assert.equal(createdAudits.length, 1, 'Draft creation must commit exactly one audit');
    assert.equal(createdAudits[0]?.userId, h.admin.id);

    let trial = await h.ok('/accounting/trial-balance');
    assert.equal(trial.some((row: any) => row.accountCode === `${RUN}.D`), false, 'DRAFT leaked into trial balance');

    const edited = await h.ok(`/accounting/entries/${draft.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_MANUAL,
        description: `${RUN} manual draft edited`,
        source: 'manual',
        lines: [
          { accountCode: `${RUN}.D`, accountName: 'QA debit', debit: '1.25', currency: 'USD', exchangeRate: '36.1234' },
          { accountCode: `${RUN}.C`, accountName: 'QA credit', credit: '1.25', currency: 'USD', exchangeRate: '36.1234' }
        ]
      })
    });
    assert.equal(edited.posted, false);
    assert.equal(edited.description, `${RUN} manual draft edited`);
    const editedAudits = await h.prisma.auditLog.findMany({
      where: { tenantId: h.tenant.id, action: 'ledger.entry.draft-updated',
        entity: 'LedgerEntry', entityId: draft.id }
    });
    assert.equal(editedAudits.length, 1, 'Draft edit must commit exactly one audit');
    assert.equal(editedAudits[0]?.userId, h.admin.id);
    assert.equal((editedAudits[0]?.before as any)?.description, `${RUN} manual draft`);
    assert.equal((editedAudits[0]?.after as any)?.entry?.description, `${RUN} manual draft edited`);

    // A fabricated audit actor violates the real PostgreSQL AuditLog FK.
    // The update and new audit must both roll back, leaving the good edit intact.
    await assert.rejects(
      () => runWithRuntimeTenant(h.tenant.id, () => updateDraftLedgerEntry({
        tenantId: h.tenant.id,
        entryId: draft.id,
        fiscalPeriod: PERIOD_MANUAL,
        description: `${RUN} must not persist without an audit`,
        lines: [
          { accountCode: `${RUN}.D`, accountName: 'QA debit', debit: '7.00', currency: 'USD', exchangeRate: '36.1234' },
          { accountCode: `${RUN}.C`, accountName: 'QA credit', credit: '7.00', currency: 'USD', exchangeRate: '36.1234' }
        ],
        audit: { userId: randomUUID() }
      })),
      (error: any) => error?.code === 'P2003' || error?.code === '23503',
      'Invalid audit actor must reject and roll back the manual draft edit'
    );
    const afterRejectedEdit = await h.prisma.ledgerEntry.findFirst({
      where: { id: draft.id, tenantId: h.tenant.id }
    });
    assert.equal(afterRejectedEdit?.description, `${RUN} manual draft edited`,
      'A failed audit must never leave an unaudited ledger edit');
    assert.equal(await h.prisma.auditLog.count({
      where: { tenantId: h.tenant.id, action: 'ledger.entry.draft-updated',
        entity: 'LedgerEntry', entityId: draft.id }
    }), 1, 'Rolled-back audit attempt must leave no extra evidence');

    const posted = await h.ok(`/accounting/entries/${draft.id}/post`, { method: 'POST' });
    manualPostedId = posted.id;
    assert.equal(posted.posted, true);
    assert.ok(posted.postedAt);
    assert.equal(posted.postedBy, h.admin.id);

    trial = await h.ok('/accounting/trial-balance');
    const row = trial.find((item: any) => item.accountCode === `${RUN}.D`);
    assert.ok(row, 'POSTED ledger missing from trial balance');
    assert.equal(row.debitExact, '1.25');
    assert.equal(row.balanceExact, '1.25');

    const audit = await h.prisma.auditLog.findFirst({
      where: { tenantId: h.tenant.id, action: 'ledger.entry.posted', entity: 'LedgerEntry', entityId: posted.id },
      orderBy: { createdAt: 'desc' }
    });
    assert.ok(audit, 'Posting audit was not persisted atomically');
    assert.equal(audit.userId, h.admin.id);

    await h.status(`/accounting/entries/${draft.id}/post`, 409, { method: 'POST' });
    await h.status(`/accounting/entries/${draft.id}`, 409, {
      method: 'PATCH',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_MANUAL,
        description: 'forbidden posted edit',
        lines: [
          { accountCode: `${RUN}.D`, accountName: 'QA debit', debit: '1.00' },
          { accountCode: `${RUN}.C`, accountName: 'QA credit', credit: '1.00' }
        ]
      })
    });
    await h.status(`/accounting/entries/${draft.id}`, 409, { method: 'DELETE' });
  });

  await t.test('DRAFT delete is allowed and source spoofing is rejected', async () => {
    const draft = await h.ok('/accounting/entries', {
      method: 'POST',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_MANUAL,
        description: `${RUN} deletable draft`,
        lines: [
          { accountCode: `${RUN}.TMPD`, accountName: 'Temporary debit', debit: '2.00' },
          { accountCode: `${RUN}.TMPC`, accountName: 'Temporary credit', credit: '2.00' }
        ]
      })
    });
    // Raw SQL/ORM deletion without matching audit evidence is rejected.
    await assert.rejects(
      h.prisma.ledgerEntry.delete({ where: { id: draft.id } }),
      /LEDGER_DRAFT_DELETE_AUDIT_REQUIRED/
    );
    assert.ok(await h.prisma.ledgerEntry.findUnique({ where: { id: draft.id } }),
      'A blocked unaudited deletion must preserve the draft');

    // An old, valid-looking audit for this exact draft must NEVER authorize a
    // later raw DELETE. Only audit evidence inserted in the deleting XID counts.
    const staleAudit = await h.prisma.auditLog.create({ data: {
      tenantId: h.tenant.id, userId: h.admin.id,
      action: 'ledger.entry.draft-deleted', entity: 'LedgerEntry', entityId: draft.id,
      after: { syntheticPriorTransaction: true }
    } });
    await assert.rejects(
      h.prisma.ledgerEntry.delete({ where: { id: draft.id } }),
      /LEDGER_DRAFT_DELETE_AUDIT_REQUIRED/,
      'A prior audit record must not authorize raw deletion in a new transaction'
    );
    assert.ok(await h.prisma.ledgerEntry.findUnique({ where: { id: draft.id } }),
      'A stale audit must not destroy a manual draft');
    const deleted = await h.ok(`/accounting/entries/${draft.id}`, { method: 'DELETE' });
    assert.equal(deleted.deleted, true);
    assert.equal(await h.prisma.ledgerEntry.findUnique({ where: { id: draft.id } }), null);
    const deletionAudits=await h.prisma.auditLog.findMany({
      where: { tenantId: h.tenant.id, entity: 'LedgerEntry', entityId: draft.id,
        action: 'ledger.entry.draft-deleted' }
    });
    assert.equal(deletionAudits.length,2,'Expected prior synthetic audit and atomic domain audit');
    const authorizedAudit=deletionAudits.find(row=>
      row.id!==staleAudit.id && (row.after as {deleted?:boolean}|null)?.deleted === true);
    assert.equal(authorizedAudit?.userId,h.admin.id,
      'Authorized DRAFT deletion must commit distinct actor-scoped audit atomically');
    const auditBefore=authorizedAudit?.before as {
      id:string;lines:Array<{accountCode:string;debit:string;credit:string}>
    }|null;
    const auditAfter=authorizedAudit?.after as {deleted:boolean;requestId:string|null}|null;
    assert.equal(auditBefore?.id,draft.id,'Deleted draft identity must remain in audit');
    assert.equal(auditBefore?.lines?.length,2,'Deleted draft must retain both financial lines');
    assert.ok(auditBefore?.lines.some(line=>line.accountCode===`${RUN}.TMPD` &&
      Number(line.debit)===2),'Draft debit value lost from audit snapshot');
    assert.ok(auditBefore?.lines.some(line=>line.accountCode===`${RUN}.TMPC` &&
      Number(line.credit)===2),'Draft credit value lost from audit snapshot');
    assert.equal(auditAfter?.deleted,true,'Atomic audit must record deletion outcome');
    assert.ok(auditAfter?.requestId,'Atomic audit must preserve request correlation');

    await h.status('/accounting/entries', 422, {
      method: 'POST',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_MANUAL,
        description: `${RUN} forged source`,
        source: 'sales',
        lines: [
          { accountCode: `${RUN}.FD`, accountName: 'Forged debit', debit: '1.00' },
          { accountCode: `${RUN}.FC`, accountName: 'Forged credit', credit: '1.00' }
        ]
      })
    });
  });

  await t.test('record-scoped legal hold blocks even atomically audited manual DRAFT deletion',async()=>{
    const draft=await h.ok('/accounting/entries',{
      method:'POST',body:JSON.stringify({
        fiscalPeriod:PERIOD_MANUAL,description:`${RUN} held draft`,
        lines:[
          {accountCode:`${RUN}.TMPD`,accountName:'Held debit',debit:'1.00'},
          {accountCode:`${RUN}.TMPC`,accountName:'Held credit',credit:'1.00'}
        ]
      })
    });
    // The compatibility migration projects lifecycle tenant references to TEXT,
    // matching the canonical Tenant.id and this disposable PostgreSQL fixture.
    const rows=await h.prisma.$queryRaw<Array<{id:string}>>`
      INSERT INTO public."DataLegalHold"
        ("tenantId","scopeType","entityType","recordId","reason","authorizationRef","createdBy")
      VALUES
        (${h.tenant.id},'record','LedgerEntry',${draft.id},
         'Synthetic QA accounting evidence hold',${RUN+'-HOLD'},${h.admin.id})
      RETURNING "id"::text AS id
    `;
    assert.ok(rows[0]?.id,'Legal hold fixture missing');
    try{
      await assert.rejects(
        h.prisma.$transaction(async tx=>{
          await tx.auditLog.create({data:{
            tenantId:h.tenant.id,userId:h.admin.id,
            action:'ledger.entry.draft-deleted',entity:'LedgerEntry',entityId:draft.id,
            after:{attempt:'held-entry-denied'}
          }});
          await tx.ledgerEntry.delete({where:{id:draft.id}});
        }),
        /LEGAL_HOLD_ACTIVE/,
        'An active record legal hold must outrank valid same-XID audit'
      );
      assert.ok(await h.prisma.ledgerEntry.findUnique({where:{id:draft.id}}),
        'A held draft may not disappear');
      assert.equal(await h.prisma.auditLog.count({where:{
        tenantId:h.tenant.id,entity:'LedgerEntry',entityId:draft.id,
        action:'ledger.entry.draft-deleted'
      }}),0,'A denied held-delete audit must roll back');
    } finally {
      // A legal hold is immutable except for authorized release with evidence.
      // Release in finally so even a failing test leaves no active synthetic hold.
      await h.prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT set_config('contagest.lifecycle_hold_release','true',true)`;
        await tx.$executeRaw`
          UPDATE public."DataLegalHold" SET
            "active"=false,"releasedAt"=CURRENT_TIMESTAMP,
            "releasedBy"=${h.admin.id},"releaseAuthorizationRef"=${RUN+'-RELEASE'},
            "releaseReason"='Synthetic QA fixture cleanup'
          WHERE "id"=${rows[0].id}::uuid AND "tenantId"=${h.tenant.id}
        `;
      });
    }
    const deleted=await h.ok(`/accounting/entries/${draft.id}`,{method:'DELETE'});
    assert.equal(deleted.deleted,true,'Released hold must allow an audited DRAFT delete');
  });

  await t.test('legacy/manual drafts with an origin reference cannot be edited or deleted', async () => {
    // An intentionally inconsistent legacy fixture bypasses the public draft
    // constructor; its document-origin reference must remain protected.
    const linked = await h.prisma.ledgerEntry.create({
      data: {
        tenantId:h.tenant.id, fiscalPeriod:PERIOD_MANUAL,
        description:`${RUN} provenance protected`, source:'manual',
        sourceId:`${RUN}-BUSINESS-ORIGIN`, posted:false,
        lines:{create:[
          {accountCode:`${RUN}.TMPD`,accountName:'Linked debit',debit:'1.00',credit:'0.00'},
          {accountCode:`${RUN}.TMPC`,accountName:'Linked credit',debit:'0.00',credit:'1.00'}
        ]}
      }
    });
    await h.status(`/accounting/entries/${linked.id}`,409,{
      method:'PATCH',body:JSON.stringify({
        fiscalPeriod:PERIOD_MANUAL,description:`${RUN} unauthorized reclassification`,
        lines:[
          {accountCode:`${RUN}.TMPD`,accountName:'Linked debit',debit:'1.00'},
          {accountCode:`${RUN}.TMPC`,accountName:'Linked credit',credit:'1.00'}
        ]
      })
    });
    await h.status(`/accounting/entries/${linked.id}`,409,{method:'DELETE'});
    const persisted=await h.prisma.ledgerEntry.findFirst({
      where:{id:linked.id,tenantId:h.tenant.id},include:{lines:true}
    });
    assert.equal(persisted?.sourceId,`${RUN}-BUSINESS-ORIGIN`,
      'Unauthorized operations must preserve the business origin');
    assert.equal(persisted?.lines.length,2,'Unauthorized edit must not alter ledger lines');
  });

  await t.test('reversal creates a new POSTED inverse, leaves original intact and cannot chain', async () => {
    const originalBefore = await h.prisma.ledgerEntry.findUnique({ where: { id: manualPostedId }, include: { lines: true } });
    assert.ok(originalBefore);
    const beforeLines = snapshotLines(originalBefore);

    const reversal = await h.ok(`/accounting/entries/${manualPostedId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ fiscalPeriod: PERIOD_REVERSE, description: `${RUN} manual reversal` })
    });
    manualReversalId = reversal.id;
    assert.equal(reversal.posted, true);
    assert.equal(reversal.reversalOfId, manualPostedId);
    assert.equal(reversal.postedBy, h.admin.id);

    const storedReversal = await h.prisma.ledgerEntry.findUnique({ where: { id: reversal.id }, include: { lines: true } });
    const originalAfter = await h.prisma.ledgerEntry.findUnique({ where: { id: manualPostedId }, include: { lines: true } });
    assert.ok(storedReversal);
    assert.ok(originalAfter);
    assertExactReversal(originalBefore, storedReversal);
    assert.equal(originalAfter.description, originalBefore.description);
    assert.deepEqual(snapshotLines(originalAfter), beforeLines, 'Original ledger mutated after reversal');

    const audit = await h.prisma.auditLog.findFirst({
      where: { tenantId: h.tenant.id, action: 'ledger.entry.reversed', entityId: reversal.id },
      orderBy: { createdAt: 'desc' }
    });
    assert.ok(audit, 'Reversal audit was not persisted atomically');
    assert.equal(audit.userId, h.admin.id);

    await h.status(`/accounting/entries/${manualPostedId}/reverse`, 409, {
      method: 'POST',
      body: JSON.stringify({ fiscalPeriod: PERIOD_REVERSE })
    });
    await h.status(`/accounting/entries/${manualReversalId}/reverse`, 409, {
      method: 'POST',
      body: JSON.stringify({ fiscalPeriod: PERIOD_REVERSE })
    });
  });

  await t.test('closed period rejects both posting and reversal', async () => {
    const draft = await h.ok('/accounting/entries', {
      method: 'POST',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_CLOSED,
        description: `${RUN} closed-period draft`,
        lines: [
          { accountCode: `${RUN}.CLOSED.D`, accountName: 'Closed debit', debit: '5.00' },
          { accountCode: `${RUN}.CLOSED.C`, accountName: 'Closed credit', credit: '5.00' }
        ]
      })
    });
    const period = await h.ok('/accounting/closing-periods', {
      method: 'POST',
      body: JSON.stringify({ period: PERIOD_CLOSED, note: `${RUN} QA closed` })
    });
    await h.ok(`/accounting/closing-periods/${period.id}/close`, { method: 'POST', body: JSON.stringify({ note: `${RUN} QA close` }) });

    await h.status(`/accounting/entries/${draft.id}/post`, 409, { method: 'POST' });
    // Even direct PostgreSQL callers that insert matching audit evidence in the
    // same transaction cannot remove an unposted draft after period close.
    await assert.rejects(
      h.prisma.$transaction(async tx=>{
        await tx.auditLog.create({data:{
          tenantId:h.tenant.id,userId:h.admin.id,
          action:'ledger.entry.draft-deleted',entity:'LedgerEntry',entityId:draft.id,
          after:{attempt:'closed-period-unauthorized'}
        }});
        await tx.ledgerEntry.delete({where:{id:draft.id}});
      }),
      /ACCOUNTING_PERIOD_CLOSED/,
      'A current-transaction audit must never override a closed period'
    );
    assert.ok(await h.prisma.ledgerEntry.findUnique({where:{id:draft.id}}),
      'Closed-period deletion must not remove the draft');
    assert.equal(await h.prisma.auditLog.count({where:{
      tenantId:h.tenant.id,entity:'LedgerEntry',entityId:draft.id,
      action:'ledger.entry.draft-deleted'
    }}),0,'Failed closed-period deletion must roll back attempted audit');

    const openDraft = await h.ok('/accounting/entries', {
      method: 'POST',
      body: JSON.stringify({
        fiscalPeriod: PERIOD_REVERSE,
        description: `${RUN} reverse-closed-source`,
        lines: [
          { accountCode: `${RUN}.RCD`, accountName: 'Reverse closed debit', debit: '3.00' },
          { accountCode: `${RUN}.RCC`, accountName: 'Reverse closed credit', credit: '3.00' }
        ]
      })
    });
    const openPosted = await h.ok(`/accounting/entries/${openDraft.id}/post`, { method: 'POST' });
    await h.status(`/accounting/entries/${openPosted.id}/reverse`, 409, {
      method: 'POST',
      body: JSON.stringify({ fiscalPeriod: PERIOD_CLOSED })
    });
  });

  await t.test('issued sale is POSTED atomically and can reverse into a later open period after original close', async () => {
    const sale = await h.ok('/sales', {
      method: 'POST',
      body: JSON.stringify({
        number: `${RUN}-SALE`,
        fiscalPeriod: PERIOD_SALE,
        status: 'issued',
        currency: 'USD',
        exchangeRate: '36.1234',
        lines: [{ description: 'QA91 sale line', quantity: '1.000', unitPrice: '10.00', taxRate: '16.00' }]
      })
    });
    assert.ok(sale.ledgerEntryId);
    const original = await h.prisma.ledgerEntry.findUnique({ where: { id: sale.ledgerEntryId }, include: { lines: true } });
    assert.ok(original);
    assert.equal(original.posted, true);
    assert.ok(original.postedAt);
    assert.equal(original.postedBy, h.admin.id);
    assert.equal(original.source, 'sales');
    assert.equal(original.sourceId, sale.id);

    const postAudit = await h.prisma.auditLog.findFirst({ where: { action: 'ledger.entry.posted', entityId: original.id } });
    assert.ok(postAudit);

    const closing = await h.ok('/accounting/closing-periods', { method: 'POST', body: JSON.stringify({ period: PERIOD_SALE }) });
    await h.ok(`/accounting/closing-periods/${closing.id}/close`, { method: 'POST', body: JSON.stringify({}) });

    const cancelled = await h.ok(`/sales/${sale.id}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({
        reason: `${RUN} reverse sale after close`,
        reversalFiscalPeriod: PERIOD_SALE_REVERSE,
        reversalDate: '2097-04-15T12:00:00.000Z'
      })
    });
    assert.equal(cancelled.sale.status, 'cancelled');
    assert.ok(cancelled.reversalId);
    const reversal = await h.prisma.ledgerEntry.findUnique({ where: { id: cancelled.reversalId }, include: { lines: true } });
    assert.ok(reversal);
    assert.equal(reversal.posted, true);
    assert.equal(reversal.reversalOfId, original.id);
    assert.equal(reversal.fiscalPeriod, PERIOD_SALE_REVERSE);
    assertExactReversal(original, reversal);

    const repeated = await h.ok(`/sales/${sale.id}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({ reason: `${RUN} repeat sale cancellation`, reversalFiscalPeriod: PERIOD_SALE_REVERSE })
    });
    assert.equal(repeated.alreadyCancelled, true);
    assert.equal(repeated.reversalId, cancelled.reversalId);
  });

  await t.test('issued purchase is POSTED atomically and cancellation creates a linked inverse', async () => {
    const purchase = await h.ok('/purchases', {
      method: 'POST',
      body: JSON.stringify({
        number: `${RUN}-PURCHASE`,
        fiscalPeriod: PERIOD_PURCHASE,
        status: 'issued',
        lines: [{ description: 'QA91 purchase line', quantity: '2.000', unitCost: '7.50', taxRate: '16.00' }]
      })
    });
    assert.ok(purchase.ledgerEntryId);
    const original = await h.prisma.ledgerEntry.findUnique({ where: { id: purchase.ledgerEntryId }, include: { lines: true } });
    assert.ok(original);
    assert.equal(original.posted, true);
    assert.ok(original.postedAt);
    assert.equal(original.postedBy, h.admin.id);
    assert.equal(original.source, 'purchase');
    assert.equal(original.sourceId, purchase.id);

    const cancelled = await h.ok(`/purchases/${purchase.id}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({ reason: `${RUN} reverse purchase`, reversalFiscalPeriod: PERIOD_PURCHASE_REVERSE })
    });
    assert.equal(cancelled.purchase.status, 'cancelled');
    assert.ok(cancelled.reversalId);
    const reversal = await h.prisma.ledgerEntry.findUnique({ where: { id: cancelled.reversalId }, include: { lines: true } });
    assert.ok(reversal);
    assert.equal(reversal.posted, true);
    assert.equal(reversal.reversalOfId, original.id);
    assertExactReversal(original, reversal);
  });

  await t.test('tenant A↔B direct IDs cannot cross the tenant scope', async () => {
    const tenantB = await h.prisma.tenant.create({
      data: { rif: `${RUN}-RIF-B`, name: `${RUN} Tenant B`, legalName: `${RUN} Tenant B` }
    });
    // A second tenant must authenticate through customer licensing and RBAC.
    const userB = await h.prisma.userProfile.create({
      data: { tenantId: tenantB.id, email: `${RUN.toLowerCase()}-b@example.test`, fullName: `${RUN} Accountant B`, status: 'active' }
    });
    const permissions = await h.prisma.permission.findMany({
      where: { key: { in: ['accounting.view', 'accounting.post'] } }
    });
    assert.deepEqual(permissions.map(permission => permission.key).sort(), ['accounting.post', 'accounting.view']);
    const roleB = await h.prisma.role.create({
      data: { tenantId: tenantB.id, name: `${RUN} Accountant B`, system: false }
    });
    await h.prisma.userRole.create({ data: { userId: userB.id, roleId: roleB.id } });
    await h.prisma.rolePermission.createMany({
      data: permissions.map(permission => ({ roleId: roleB.id, permissionId: permission.id }))
    });

    const customerId = `${RUN}-B-customer`;
    const subscriptionId = `${RUN}-B-subscription`;
    const subscriptionTenantId = `${RUN}-B-subscription-tenant`;
    const licenseId = `${RUN}-B-license`;
    await h.prisma.$executeRaw`
      INSERT INTO public."CustomerAccount"
        ("id","legalName","rif","segment","status","metadata","createdAt","updatedAt")
      VALUES
        (${customerId},${`${RUN} Tenant B Customer`},${`J-${RUN.slice(-8)}`},'qa','active','{}'::jsonb,now(),now())
    `;
    await h.prisma.$executeRaw`
      INSERT INTO public."Subscription"
        ("id","customerAccountId","planCode","customerSegment","billingCycle","currency","amount","status","startsAt","maxTenants","maxUsers","supportLevel","metadata","createdAt","updatedAt")
      VALUES
        (${subscriptionId},${customerId},'qa91','qa','monthly','USD',1,'active',now(),1,1,'standard','{}'::jsonb,now(),now())
    `;
    await h.prisma.$executeRaw`
      INSERT INTO public."SubscriptionTenant"
        ("id","subscriptionId","tenantId","status","createdAt","updatedAt")
      VALUES
        (${subscriptionTenantId},${subscriptionId},${tenantB.id},'active',now(),now())
    `;
    const keyHash = (randomUUID() + randomUUID()).replace(/-/g, '');
    await h.prisma.$executeRaw`
      INSERT INTO public."LicenseKey"
        ("id","tenantId","userId","userEmail","plan","keyHash","keyPreview","modules","expiresAt","status","subscriptionId","createdAt","updatedAt")
      VALUES
        (${licenseId},${tenantB.id},${userB.id},${userB.email},'qa91',${keyHash},${`${RUN.slice(0, 12)}…`},'["contabilidad","libro-mayor"]'::jsonb,'2099-12-31T23:59:59.000Z'::timestamptz,'active',${subscriptionId},now(),now())
    `;

    const tokenB = await h.issueSessionTokenFor(userB, tenantB.id);
    await acceptCurrentLegalForSyntheticQaActor(h, tokenB);
    // Prove B can actually write and read its own ledger before testing denial.
    const hB = { tenant: tenantB, prisma: h.prisma, ok: (path: string, options?: RequestInit) => h.ok(path, options, tokenB) };
    await prepareQaManualPostingAccounts(hB, [
      { code: `${RUN}.BD`, nature: 'debit' },
      { code: `${RUN}.BC`, nature: 'credit' }
    ]);
    const body = JSON.stringify({
      fiscalPeriod: PERIOD_MANUAL,
      description: `${RUN} tenant B draft`,
      lines: [
        { accountCode: `${RUN}.BD`, accountName: 'Tenant B debit', debit: '4.00' },
        { accountCode: `${RUN}.BC`, accountName: 'Tenant B credit', credit: '4.00' }
      ]
    });
    const entryB = await hB.ok('/accounting/entries', { method: 'POST', body });
    assert.equal(entryB.tenantId, tenantB.id);
    assert.equal(entryB.posted, false);
    const visibleToB = await hB.ok('/accounting/entries');
    assert.ok(visibleToB.some((entry: any) => entry.id === entryB.id), 'Tenant B cannot read its own ledger');
    assert.equal(visibleToB.some((entry: any) => entry.id === manualPostedId), false, 'Tenant B enumerated Tenant A ledger');
    const visibleToA = await h.ok('/accounting/entries');
    assert.ok(visibleToA.some((entry: any) => entry.id === manualPostedId), 'Tenant A cannot read its own ledger');
    assert.equal(visibleToA.some((entry: any) => entry.id === entryB.id), false, 'Tenant A enumerated Tenant B ledger');

    const ids = [manualPostedId, entryB.id];
    const capture = async () => ({
      entries: await h.prisma.ledgerEntry.findMany({
        where: { id: { in: ids } }, orderBy: { id: 'asc' }, include: { lines: { orderBy: { id: 'asc' } } }
      }),
      reversals: await h.prisma.ledgerEntry.count({ where: { reversalOfId: { in: ids } } }),
      audits: await h.prisma.auditLog.count({ where: { entity: 'LedgerEntry', entityId: { in: ids } } })
    });
    const before = await capture();
    assert.equal(before.entries.length, 2);

    for (const [foreignId, token] of [[entryB.id, h.token], [manualPostedId, tokenB]]) {
      await h.status(`/accounting/entries/${foreignId}/post`, 404, { method: 'POST' }, token);
      await h.status(`/accounting/entries/${foreignId}/reverse`, 404, {
        method: 'POST', body: JSON.stringify({ fiscalPeriod: PERIOD_REVERSE })
      }, token);
      await h.status(`/accounting/entries/${foreignId}`, 404, { method: 'PATCH', body }, token);
      await h.status(`/accounting/entries/${foreignId}`, 404, { method: 'DELETE' }, token);
    }
    // A header alone cannot grant identity; a signed B session cannot be retargeted to A.
    await h.status('/accounting/entries', 401, { headers: { 'x-tenant-id': tenantB.id } }, '');
    const withForgedHeader = await h.ok('/accounting/entries', { headers: { 'x-tenant-id': h.tenant.id } }, tokenB);
    assert.ok(withForgedHeader.some((entry: any) => entry.id === entryB.id));
    assert.equal(withForgedHeader.some((entry: any) => entry.id === manualPostedId), false);
    assert.deepEqual(await capture(), before, 'Denied cross-tenant mutations changed ledger or audit state');
  });

  await t.test('unauthenticated accounting access is denied', async () => {
    await h.status('/accounting/entries', 401, { method: 'GET' }, '');
    await h.status(`/accounting/entries/${manualPostedId}/reverse`, 401, {
      method: 'POST',
      body: JSON.stringify({ fiscalPeriod: PERIOD_REVERSE })
    }, '');
  });
});
