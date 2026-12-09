import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../database/prisma.js';
import { asyncHandler, HttpError, ok } from '../../shared/http.js';
import { requirePermission, requireTenant } from '../../shared/middleware/context.js';
import { validateBody } from '../../shared/middleware/validate.js';
import { validateTenantMutationReferences } from '../../shared/middleware/tenant-reference-guard.js';
import { writeAudit } from '../../shared/services/audit.service.js';
import { runFinancialIdempotentMutation } from '../../shared/services/financial-idempotency.service.js';
import { allocateDocumentNumber, PURCHASE_INVOICE_SEQUENCE_KEY } from '../../shared/services/document-sequence.service.js';
import { assertBalanced, assertPeriodOpen, inverseLedgerLines, purchaseInvoiceLinesForLedger } from '../accounting/accounting.service.js';
import { resolveSemanticPostingAccounts } from '../chart-accounts/account-role.repository.js';
import { calculateInvoiceTotals } from '../../shared/financial/invoice.js';
import { decimalSchema } from '../../shared/financial/zod.js';
import { ONE } from '../../shared/financial/decimal.js';
import { convertToFunctional, functionalizeBalancedLedgerLines, resolveFxContext } from '../../shared/financial/fx.js';
import { copyLedgerLineSnapshotsForReversal, getFxPolicy, recordDocumentSnapshot, recordLedgerLineSnapshots } from '../currency/fx.repository.js';
import { parseCrudListWindow } from '../crud-policy.js';
import { deletePurchaseDraft } from './purchase-draft.service.js';

const router = Router();
router.use(requireTenant, requirePermission('purchases.manage'));

const lineSchema = z.object({
  productId: z.string().optional(),
  description: z.string().min(2),
  quantity: decimalSchema('quantity', { positive: true }),
  unitCost: decimalSchema('money', { nonnegative: true }),
  taxRate: decimalSchema('percentage', { defaultValue: 16, nonnegative: true })
});

const purchaseSchema = z.object({
  supplierId: z.string().optional(),
  number: z.string().trim().min(1).optional(),
  controlNo: z.string().optional(),
  issueDate: z.coerce.date().optional(),
  fiscalPeriod: z.string().min(6),
  currency: z.string().default('VES'),
  exchangeRate: decimalSchema('exchangeRate', { defaultValue: 1, positive: true }),
  exchangeRateDate: z.coerce.date().optional(),
  exchangeRateSource: z.string().trim().min(2).max(120).optional(),
  // A new purchase cannot start paid/overdue without payment or ageing events.
  // Those states are derived from the existing AP/payment lifecycle, not trusted from JSON.
  status: z.enum(['draft', 'issued']).default('issued'),
  ocrStatus: z.string().optional(),
  lines: z.array(lineSchema).min(1)
});

const cancellationSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional(),
  reversalFiscalPeriod: z.string().regex(/^\d{4}-\d{2}$/, 'Usa formato AAAA-MM.').optional(),
  reversalDate: z.coerce.date().optional()
});
const context = (req: any) => req.context as { tenantId: string; userId?: string; ip?: string; userAgent?: string };
const requestId = (req: any) => String(req.requestId || '') || null;
const idempotencyKey = (req: any) => req.header('Idempotency-Key') || null;
const requireActor = (ctx: ReturnType<typeof context>) => {
  const actorId = String(ctx.userId || '').trim();
  if (!actorId) throw new HttpError(401, 'La operación financiera requiere un actor autenticado.');
  return actorId;
};

router.get('/', asyncHandler(async (req, res) => {
  const { tenantId } = context(req);
  const { take } = parseCrudListWindow({ take: req.query.take });
  const rows = await prisma.purchaseInvoice.findMany({ where: { tenantId }, include: { supplier: true, lines: true }, orderBy: { issueDate: 'desc' }, take });
  ok(res, rows);
}));

router.post('/', validateBody(purchaseSchema), asyncHandler(async (req, res) => {
  const ctx = context(req);
  const actorId = req.body.status === 'draft' ? null : requireActor(ctx);
  const calculated = calculateInvoiceTotals(req.body.lines.map((line: any) => ({ quantity: line.quantity, unitAmount: line.unitCost, taxRate: line.taxRate })));
  const lines = req.body.lines.map((line: any, index: number) => ({ ...line, total: calculated.lines[index].total }));
  const subtotal = calculated.subtotal;
  const iva = calculated.tax;
  const total = calculated.total;

  const execution = await runFinancialIdempotentMutation({
    tenantId: ctx.tenantId,
    scope: 'purchases.create',
    key: idempotencyKey(req),
    request: req.body,
    requestId: requestId(req),
    replay: async (tx, record) => {
      if (!record.resourceId) throw new HttpError(409, 'El resultado original de la compra no tiene recurso asociado.', { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', scope: 'purchases.create' });
      const purchase = await tx.purchaseInvoice.findFirst({ where: { id: record.resourceId, tenantId: ctx.tenantId }, include: { supplier: true, lines: true } });
      if (!purchase) throw new HttpError(409, 'La compra original ya no puede reconstruirse.', { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', scope: 'purchases.create' });
      const ledger = await tx.ledgerEntry.findFirst({ where: { tenantId: ctx.tenantId, source: 'purchase', sourceId: purchase.id }, select: { id: true } });
      return { ...purchase, ledgerEntryId: ledger?.id || null };
    }
  }, async (tx) => {
    // Middleware rejects foreign references before entering the financial flow.
    // Revalidate inside the SAME transaction as creation to prevent bypasses
    // through internal callers or later route/middleware refactors. Do not
    // create supplier/product data or a second tenant-reference authority.
    await validateTenantMutationReferences(tx, ctx.tenantId, '/purchases', req.body);
    if (req.body.status !== 'draft') await assertPeriodOpen(ctx.tenantId, req.body.fiscalPeriod, tx);
    const policy = await getFxPolicy(ctx.tenantId, tx);
    const fx = resolveFxContext({
      originalCurrency: req.body.currency,
      functionalCurrency: policy.functionalCurrency,
      exchangeRate: req.body.exchangeRate,
      rateDate: req.body.exchangeRateDate,
      rateSource: req.body.exchangeRateSource,
      documentDate: req.body.issueDate || new Date()
    });
    const number = req.body.number || (await allocateDocumentNumber({ tenantId: ctx.tenantId, key: PURCHASE_INVOICE_SEQUENCE_KEY }, tx)).number;
    const purchase = await tx.purchaseInvoice.create({
      data: {
        tenantId: ctx.tenantId,
        supplierId: req.body.supplierId,
        number,
        controlNo: req.body.controlNo,
        issueDate: req.body.issueDate,
        fiscalPeriod: req.body.fiscalPeriod,
        currency: fx.originalCurrency,
        subtotal,
        iva,
        total,
        status: req.body.status,
        ocrStatus: req.body.ocrStatus,
        lines: { create: lines }
      },
      include: { supplier: true, lines: true }
    });

    let ledgerEntryId: string | null = null;
    if (purchase.status !== 'draft') {
      const accounts = await resolveSemanticPostingAccounts(tx, ctx.tenantId, ['cost_of_sales', 'vat_input', 'ap']);
      const originalLedgerLines = purchaseInvoiceLinesForLedger(purchase, accounts);
      assertBalanced(originalLedgerLines);
      const functionalized = functionalizeBalancedLedgerLines(originalLedgerLines, fx.exchangeRate);
      const ledgerLines = functionalized.lines.map((line) => ({ accountCode: line.accountCode, accountName: line.accountName, debit: line.functionalDebit, credit: line.functionalCredit }));
      assertBalanced(ledgerLines);
      const draftLedger = await tx.ledgerEntry.create({
        data: {
          tenantId: ctx.tenantId,
          fiscalPeriod: purchase.fiscalPeriod,
          description: `Compra ${purchase.number}`,
          source: 'purchase',
          sourceId: purchase.id,
          purchaseInvoiceId: purchase.id,
          posted: false,
          postedAt: null,
          postedBy: null,
          reversalOfId: null,
          lines: { create: ledgerLines.map((line) => ({ ...line, currency: fx.functionalCurrency, exchangeRate: ONE })) }
        }
      });
      const postedAt = new Date();
      const ledgerEntry = await tx.ledgerEntry.update({ where: { id: draftLedger.id }, data: { posted: true, postedAt, postedBy: actorId! } });
      await recordDocumentSnapshot({
        tenantId: ctx.tenantId,
        documentType: 'purchase',
        documentId: purchase.id,
        originalCurrency: fx.originalCurrency,
        functionalCurrency: fx.functionalCurrency,
        exchangeRate: fx.exchangeRate,
        rateDate: fx.rateDate,
        rateSource: fx.rateSource,
        originalSubtotal: subtotal,
        originalTax: iva,
        originalTotal: total,
        functionalSubtotal: convertToFunctional(subtotal, fx.exchangeRate),
        functionalTax: convertToFunctional(iva, fx.exchangeRate),
        functionalTotal: convertToFunctional(total, fx.exchangeRate)
      }, tx);
      await recordLedgerLineSnapshots({ tenantId: ctx.tenantId, ledgerEntryId: ledgerEntry.id, lines: functionalized.lines, originalCurrency: fx.originalCurrency, functionalCurrency: fx.functionalCurrency, exchangeRate: fx.exchangeRate, rateDate: fx.rateDate, rateSource: fx.rateSource }, tx);
      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: actorId,
          action: 'ledger.entry.posted',
          entity: 'LedgerEntry',
          entityId: ledgerEntry.id,
          before: { posted: false, source: 'purchase', sourceId: purchase.id, fiscalPeriod: purchase.fiscalPeriod },
          after: { posted: true, postedAt: postedAt.toISOString(), postedBy: actorId, source: 'purchase', sourceId: purchase.id, fiscalPeriod: purchase.fiscalPeriod, originalCurrency: fx.originalCurrency, functionalCurrency: fx.functionalCurrency, exchangeRate: fx.exchangeRate.toFixed(4), exchangeRateDate: fx.rateDate.toISOString(), exchangeRateSource: fx.rateSource, roundingAdjustment: functionalized.roundingAdjustment.toFixed(2), requestId: requestId(req) },
          ipAddress: ctx.ip || null,
          userAgent: ctx.userAgent || null
        }
      });
      ledgerEntryId = ledgerEntry.id;
    }
    const data = { ...purchase, ledgerEntryId };
    // Creation (including a draft) and its business audit are one mutation.
    // Keep the existing audit shape and action, but fail closed on audit error.
    await writeAudit({
      tenantId: ctx.tenantId, userId: ctx.userId, action: 'create',
      entity: 'PurchaseInvoice', entityId: purchase.id,
      after: JSON.parse(JSON.stringify(data)),
      ipAddress: ctx.ip, userAgent: ctx.userAgent
    }, tx);
    return { data, resourceType: 'PurchaseInvoice', resourceId: purchase.id };
  });

  res.setHeader('Idempotency-Replayed', execution.replayed ? 'true' : 'false');
  if (execution.replayed) {
    await writeAudit({ tenantId: ctx.tenantId, userId: ctx.userId, action: 'idempotency.replay', entity: 'PurchaseInvoice', entityId: (execution.data as any).id, after: { scope: 'purchases.create', recordId: execution.recordId, originalRequestId: execution.originalRequestId, requestId: requestId(req) }, ipAddress: ctx.ip, userAgent: ctx.userAgent });
  }
  ok(res, execution.data, execution.responseCode);
}));

router.patch('/:id/cancel', validateBody(cancellationSchema), asyncHandler(async (req, res) => {
  const ctx = context(req);
  const actorId = requireActor(ctx);
  const purchaseId = req.params.id;
  const scope = 'purchases.cancel';
  let beforePurchase: any = null;

  const execution = await runFinancialIdempotentMutation({
    tenantId: ctx.tenantId,
    scope,
    key: idempotencyKey(req),
    request: { purchaseId, ...req.body },
    requestId: requestId(req),
    replay: async (tx, record) => {
      const resourceId = record.resourceId || purchaseId;
      const purchase = await tx.purchaseInvoice.findFirst({ where: { id: resourceId, tenantId: ctx.tenantId }, include: { supplier: true, lines: true } });
      if (!purchase) throw new HttpError(409, 'La anulación original ya no puede reconstruirse.', { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', scope });
      const reversal = await tx.ledgerEntry.findFirst({ where: { tenantId: ctx.tenantId, source: 'manual', sourceId: `purchase-cancel:${purchase.id}` } });
      return { purchase, reversalId: reversal?.id || null, alreadyCancelled: true };
    }
  }, async (tx) => {
    const lockKey = `${scope}:${ctx.tenantId}:${purchaseId}`;
    await tx.$queryRaw<Array<{ locked: string | null }>>`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`;

    // Serialize purchase cancellation with VAT withholding application to
    // prevent a payable tax journal whose original purchase is concurrently reversed.
    await tx.$queryRaw`
      SELECT "id" FROM public."PurchaseInvoice"
      WHERE "id"=${purchaseId} AND "tenantId"=${ctx.tenantId} FOR UPDATE
    `;
    const purchase = await tx.purchaseInvoice.findFirst({ where: { id: purchaseId, tenantId: ctx.tenantId }, include: { supplier: true, lines: true } });
    if (!purchase) throw new HttpError(404, 'Compra no encontrada.');
    beforePurchase = purchase;
    if (purchase.status === 'draft') throw new HttpError(409, 'Los borradores se eliminan; no se anulan.');
    const activeRetentions=await tx.$queryRaw<Array<{id:string}>>`
      SELECT "id" FROM public."FiscalWithholdingApplication"
      WHERE "tenantId"=${ctx.tenantId} AND "purchaseInvoiceId"=${purchase.id}
        AND "kind"='RET_IVA' AND "status"='POSTED'
      LIMIT 1
    `;
    if(activeRetentions.length)throw new HttpError(409,
      'Reversa primero la aplicación contable RET_IVA activa; de lo contrario quedaría una retención por pagar sin compra vigente.',
      {code:'RETIVA_ACTIVE_APPLICATION_CANCEL_DENIED'});

    const originals = await tx.ledgerEntry.findMany({
      where: { tenantId: ctx.tenantId, reversalOfId: null, OR: [{ source: 'purchase', sourceId: purchase.id }, { source: 'purchase', purchaseInvoiceId: purchase.id }] },
      include: { lines: true, reversedBy: true },
      orderBy: { createdAt: 'asc' }
    });
    if (originals.length > 1) throw new HttpError(409, 'La compra posee múltiples asientos originales. Requiere conciliación antes de anular para evitar un reverso ambiguo.');
    const original = originals[0] || null;
    const reversalSourceId = `purchase-cancel:${purchase.id}`;

    if (purchase.status === 'cancelled') {
      const reversal = original?.reversedBy || await tx.ledgerEntry.findFirst({ where: { tenantId: ctx.tenantId, source: 'manual', sourceId: reversalSourceId } });
      return { data: { purchase, reversalId: reversal?.id || null, alreadyCancelled: true }, resourceType: 'PurchaseInvoice', resourceId: purchase.id };
    }
    if (!original) throw new HttpError(409, 'La compra emitida no posee un asiento contable original. Debe conciliarse antes de anular; no se permite cancelar sin efecto contable trazable.');
    if (!original.posted) throw new HttpError(409, 'El asiento original de la compra no está contabilizado. Resuelve el backfill/inconsistencia antes de anular.');

    const reversalFiscalPeriod = req.body.reversalFiscalPeriod || purchase.fiscalPeriod;
    await assertPeriodOpen(ctx.tenantId, reversalFiscalPeriod, tx);
    let reversalId: string | null = original.reversedBy?.id || null;
    if (!reversalId) {
      const reversalLines = inverseLedgerLines(original.lines);
      const draftReversal = await tx.ledgerEntry.create({
        data: {
          tenantId: ctx.tenantId,
          date: req.body.reversalDate || new Date(),
          fiscalPeriod: reversalFiscalPeriod,
          description: `Reverso por anulación de compra ${purchase.number}`,
          source: 'manual',
          sourceId: reversalSourceId,
          purchaseInvoiceId: purchase.id,
          posted: false,
          postedAt: null,
          postedBy: null,
          reversalOfId: null,
          lines: { create: reversalLines.map((line) => ({ accountCode: line.accountCode, accountName: line.accountName, debit: line.debit, credit: line.credit, currency: line.currency, exchangeRate: line.exchangeRate })) }
        }
      });
      const postedAt = new Date();
      const reversal = await tx.ledgerEntry.update({ where: { id: draftReversal.id }, data: { posted: true, postedAt, postedBy: actorId, reversalOfId: original.id } });
      await copyLedgerLineSnapshotsForReversal({ tenantId: ctx.tenantId, originalEntryId: original.id, reversalEntryId: reversal.id }, tx);
      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: actorId,
          action: 'ledger.entry.reversed',
          entity: 'LedgerEntry',
          entityId: reversal.id,
          before: { originalId: original.id, fiscalPeriod: original.fiscalPeriod, source: 'purchase' },
          after: { reversalId: reversal.id, reversalOfId: original.id, fiscalPeriod: reversalFiscalPeriod, postedAt: postedAt.toISOString(), source: 'purchase-cancel', requestId: requestId(req) },
          ipAddress: ctx.ip || null,
          userAgent: ctx.userAgent || null
        }
      });
      reversalId = reversal.id;
    }
    const cancelled = await tx.purchaseInvoice.update({ where: { id: purchase.id }, data: { status: 'cancelled' }, include: { supplier: true, lines: true } });
    return { data: { purchase: cancelled, reversalId, reversedEntries: [original.id], alreadyCancelled: false }, resourceType: 'PurchaseInvoice', resourceId: purchase.id };
  });

  res.setHeader('Idempotency-Replayed', execution.replayed ? 'true' : 'false');
  if (execution.replayed) {
    await writeAudit({ tenantId: ctx.tenantId, userId: ctx.userId, action: 'idempotency.replay', entity: 'PurchaseInvoice', entityId: purchaseId, after: { scope, recordId: execution.recordId, originalRequestId: execution.originalRequestId, requestId: requestId(req) }, ipAddress: ctx.ip, userAgent: ctx.userAgent });
  } else {
    await writeAudit({ tenantId: ctx.tenantId, userId: ctx.userId, action: 'cancel', entity: 'PurchaseInvoice', entityId: purchaseId, before: beforePurchase, after: { ...execution.data, reason: req.body.reason || 'Anulación solicitada desde Compras', reversalFiscalPeriod: req.body.reversalFiscalPeriod || beforePurchase?.fiscalPeriod }, ipAddress: ctx.ip, userAgent: ctx.userAgent });
  }
  ok(res, execution.data, execution.responseCode);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const ctx = context(req);
  const result = await deletePurchaseDraft({
    tenantId: ctx.tenantId,
    actorId: requireActor(ctx),
    purchaseId: req.params.id,
    ipAddress: ctx.ip,
    userAgent: ctx.userAgent,
  });
  ok(res, result);
}));

export default router;
