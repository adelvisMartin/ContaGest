import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../database/prisma.js';
import { asyncHandler, HttpError, ok } from '../../shared/http.js';
import { requirePermission, requireTenant } from '../../shared/middleware/context.js';
import { validateBody } from '../../shared/middleware/validate.js';
import { validateTenantMutationReferences } from '../../shared/middleware/tenant-reference-guard.js';
import { assertBalanced, assertPeriodOpen, inverseLedgerLines, salesInvoiceLinesForLedger } from '../accounting/accounting.service.js';
import { resolveSemanticPostingAccounts } from '../chart-accounts/account-role.repository.js';
import { writeAudit } from '../../shared/services/audit.service.js';
import { runFinancialIdempotentMutation } from '../../shared/services/financial-idempotency.service.js';
import { allocateDocumentNumber, SALES_INVOICE_SEQUENCE_KEY } from '../../shared/services/document-sequence.service.js';
import { calculateInvoiceTotals } from '../../shared/financial/invoice.js';
import { decimalSchema } from '../../shared/financial/zod.js';
import { ONE, ZERO, money } from '../../shared/financial/decimal.js';
import { decidePosScanMatch, normalizePosScanCode } from '../pos/pos-scan-code.js';
import { PosStockPreviewError, previewPosStock, validatePosStockLines } from '../pos/pos-stock-preview.js';
import { convertToFunctional, functionalizeBalancedLedgerLines, resolveFxContext } from '../../shared/financial/fx.js';
import { copyLedgerLineSnapshotsForReversal, getFxPolicy, recordDocumentSnapshot, recordLedgerLineSnapshots } from '../currency/fx.repository.js';

const router = Router();
router.use(requireTenant);

const lineSchema = z.object({
  productId: z.string().optional(),
  description: z.string().min(2),
  quantity: decimalSchema('quantity', { positive: true }),
  unitPrice: decimalSchema('money', { nonnegative: true }),
  taxRate: decimalSchema('percentage', { defaultValue: 16, nonnegative: true })
});
const saleSchema = z.object({
  clientId: z.string().optional(),
  number: z.string().trim().min(1).optional(),
  controlNo: z.string().optional(),
  issueDate: z.coerce.date().optional(),
  fiscalPeriod: z.string().min(6),
  currency: z.string().default('VES'),
  exchangeRate: decimalSchema('exchangeRate', { defaultValue: 1, positive: true }),
  exchangeRateDate: z.coerce.date().optional(),
  exchangeRateSource: z.string().trim().min(2).max(120).optional(),
  status: z.enum(['draft', 'issued', 'paid', 'overdue']).default('issued'),
  notes: z.string().optional(),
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

router.get('/pos/product-lookup', requirePermission('sales.view'), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const tenantId = context(req).tenantId;
  const code = normalizePosScanCode(req.query.code);
  if (!code) throw new HttpError(400, 'Código de producto inválido.');

  const matches = await prisma.product.findMany({
    where: {
      tenantId,
      active: true,
      OR: [
        { sku: code },
        { barcode: code },
        { productCodes: { some: { tenantId, active: true, kind: 'barcode', value: code } } }
      ]
    },
    select: { id: true, sku: true, barcode: true, name: true, unit: true },
    take: 2
  });
  const decision = decidePosScanMatch(matches);
  if (decision.kind === 'not_found') throw new HttpError(404, 'Producto no encontrado para el código.');
  if (decision.kind === 'ambiguous') throw new HttpError(409, 'Código asociado a más de un producto. Requiere revisión.');
  ok(res, decision.value);
}));

const posStockSchema = z.object({
  lines:z.array(z.object({
    productId:z.string().uuid(),
    quantity:z.string()
  }).strict()).min(1).max(100)
}).strict();

router.post('/pos/stock-preview', requirePermission('sales.view'), validateBody(posStockSchema), asyncHandler(async (req, res) => {
  // Read-only POS information, never a checkout authorization or inventory lock.
  res.setHeader('Cache-Control', 'private, no-store');
  const tenantId = context(req).tenantId;
  let lines;
  try {
    lines = validatePosStockLines(req.body.lines);
  } catch (error) {
    if (error instanceof PosStockPreviewError) throw new HttpError(400, 'Carrito POS inválido.', { code:error.code });
    throw error;
  }

  const products = await prisma.product.findMany({
    where:{tenantId,active:true,id:{in:lines.map(line=>line.productId)}},
    select:{id:true,stock:true,reserved:true}
  });
  try {
    const preview = previewPosStock(lines, products.map(item=>({
      id:item.id,
      stock:item.stock.toFixed(3),
      reserved:item.reserved.toFixed(3)
    })));
    ok(res, preview);
  } catch (error) {
    if (error instanceof PosStockPreviewError) {
      throw new HttpError(409, 'La disponibilidad del carrito no puede confirmarse con este catálogo.', { code:error.code });
    }
    throw error;
  }
}));

// Quoted catalog values are informational, not a fiscal or payment authority.
// Fetch one tenant-scoped snapshot for quote and global stock preview together.
const posCatalogQuoteSchema = z.object({
  lines:z.array(z.object({
    productId:z.string().uuid(),
    quantity:z.string(),
    expectedSku:z.string().min(1).max(64).refine(sku=>normalizePosScanCode(sku)===sku)
  }).strict()).min(1).max(100)
}).strict();

router.post('/pos/catalog-quote-preview', requirePermission('sales.view'), validateBody(posCatalogQuoteSchema), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const tenantId = context(req).tenantId;
  let lines;
  try {
    lines = validatePosStockLines(req.body.lines);
  } catch (error) {
    if (error instanceof PosStockPreviewError) throw new HttpError(400, 'Carrito POS inválido.', { code:error.code });
    throw error;
  }
  const products = await prisma.product.findMany({
    where:{tenantId,active:true,id:{in:lines.map(line=>line.productId)}},
    select:{id:true,sku:true,name:true,price:true,taxRate:true,stock:true,reserved:true}
  });
  let stock;
  try {
    stock = previewPosStock(lines, products.map(item=>({
      id:item.id,stock:item.stock.toFixed(3),reserved:item.reserved.toFixed(3)
    })));
  } catch (error) {
    if (error instanceof PosStockPreviewError) throw new HttpError(409, 'La cotización requiere revisar los productos y el inventario.', { code:error.code });
    throw error;
  }
  // SKU is an optimistic identity assertion, not a browser-supplied price.
  // Keep the exact case and leading zeroes; never reinterpret the code.
  const expectedSkuById = new Map(
    req.body.lines.map((line: {productId:string;expectedSku:string})=>
      [line.productId.toLowerCase(),line.expectedSku])
  );
  const byId = new Map(products.map(product=>[product.id.toLowerCase(),product]));
  const catalogLines = lines.map(line=>{
    const product = byId.get(line.productId);
    if (!product || !product.sku.trim() || !product.name.trim()) {
      throw new HttpError(409, 'El catálogo contiene un producto sin identidad verificable.');
    }
    if (product.sku !== expectedSkuById.get(line.productId)) {
      throw new HttpError(409, 'El SKU del producto cambió desde que se agregó al carrito.', {
        code:'POS_CATALOG_SKU_CHANGED'
      });
    }
    return { productId:line.productId, sku:product.sku, name:product.name,
      quantity:line.quantity,unitAmount:product.price.toFixed(2),taxRate:product.taxRate.toFixed(2) };
  });
  // Reuse the SAME calculation policy as sales.create; no duplicated tax math.
  const calculation = calculateInvoiceTotals(catalogLines);
  const quoteLines = catalogLines.map((line,index)=>({
    ...line,lineSubtotal:calculation.lines[index].total.toFixed(2)
  }));
  ok(res, {
    readOnly:true,authoritativeForCheckout:false,pricingBasis:'current_product_catalog',
    currency:null, // Product has no currency attribute; do not invent VES or FX authority.
    fiscalLocalizationApplied:false,priceListsApplied:false,
    stock,
    lines:quoteLines,
    subtotal:calculation.subtotal.toFixed(2),
    estimatedTax:calculation.tax.toFixed(2),
    estimatedTotal:calculation.total.toFixed(2)
  });
}));

router.get('/', requirePermission('sales.view'), asyncHandler(async (req, res) => {
  const tenantId = context(req).tenantId;
  const data = await prisma.salesInvoice.findMany({ where: { tenantId }, include: { client: true, lines: true }, orderBy: { issueDate: 'desc' }, take: 100 });
  ok(res, data);
}));

router.post('/', requirePermission('sales.manage'), validateBody(saleSchema), asyncHandler(async (req, res) => {
  const ctx = context(req);
  const actorId = req.body.status === 'draft' ? null : requireActor(ctx);
  const calculated = calculateInvoiceTotals(req.body.lines.map((line: any) => ({ quantity: line.quantity, unitAmount: line.unitPrice, taxRate: line.taxRate })));
  const lines = req.body.lines.map((line: any, index: number) => ({ ...line, total: calculated.lines[index].total }));
  const subtotal = calculated.subtotal;
  const iva = calculated.tax;
  const total = calculated.total;

  const execution = await runFinancialIdempotentMutation({
    tenantId: ctx.tenantId,
    scope: 'sales.create',
    key: idempotencyKey(req),
    request: req.body,
    requestId: requestId(req),
    replay: async (tx, record) => {
      if (!record.resourceId) throw new HttpError(409, 'El resultado original de la venta no tiene recurso asociado.', { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', scope: 'sales.create' });
      const sale = await tx.salesInvoice.findFirst({ where: { id: record.resourceId, tenantId: ctx.tenantId }, include: { lines: true } });
      if (!sale) throw new HttpError(409, 'La venta original ya no puede reconstruirse.', { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', scope: 'sales.create' });
      const ledger = await tx.ledgerEntry.findFirst({ where: { tenantId: ctx.tenantId, source: 'sales', sourceId: sale.id }, select: { id: true } });
      return { ...sale, ledgerEntryId: ledger?.id || null };
    }
  }, async (tx) => {
    // Revalidate tenant-owned references in the same transaction as creation,
    // using the canonical guard already shared with purchases and middleware.
    await validateTenantMutationReferences(tx, ctx.tenantId, '/sales', req.body);
    const issueDate = req.body.issueDate || res.locals.canonicalSalesPricingInstant || new Date();
    if (req.body.status !== 'draft') await assertPeriodOpen(ctx.tenantId, req.body.fiscalPeriod, tx);
    const policy = await getFxPolicy(ctx.tenantId, tx);
    const fx = resolveFxContext({
      originalCurrency: req.body.currency,
      functionalCurrency: policy.functionalCurrency,
      exchangeRate: req.body.exchangeRate,
      rateDate: req.body.exchangeRateDate,
      rateSource: req.body.exchangeRateSource,
      documentDate: issueDate
    });
    const number = req.body.number || (await allocateDocumentNumber({ tenantId: ctx.tenantId, key: SALES_INVOICE_SEQUENCE_KEY }, tx)).number;
    const sale = await tx.salesInvoice.create({
      data: {
        tenantId: ctx.tenantId,
        clientId: req.body.clientId,
        number,
        controlNo: req.body.controlNo,
        issueDate,
        fiscalPeriod: req.body.fiscalPeriod,
        currency: fx.originalCurrency,
        exchangeRate: fx.exchangeRate,
        subtotal,
        iva,
        total,
        status: req.body.status,
        notes: req.body.notes,
        lines: { create: lines }
      },
      include: { lines: true }
    });
    let ledgerEntryId: string | null = null;
    if (sale.status !== 'draft') {
      const requiredRoles = !money(sale.igtf ?? ZERO).isZero()
        ? ['ar', 'revenue', 'vat_output', 'tax_payable'] as const
        : ['ar', 'revenue', 'vat_output'] as const;
      const accounts = await resolveSemanticPostingAccounts(tx, ctx.tenantId, requiredRoles);
      const originalLedgerLines = salesInvoiceLinesForLedger(sale, accounts);
      assertBalanced(originalLedgerLines);
      const functionalized = functionalizeBalancedLedgerLines(originalLedgerLines, fx.exchangeRate);
      const ledgerLines = functionalized.lines.map((line) => ({ accountCode: line.accountCode, accountName: line.accountName, debit: line.functionalDebit, credit: line.functionalCredit }));
      assertBalanced(ledgerLines);
      const draftLedger = await tx.ledgerEntry.create({
        data: {
          tenantId: ctx.tenantId,
          fiscalPeriod: sale.fiscalPeriod,
          description: `Venta ${sale.number}`,
          source: 'sales',
          sourceId: sale.id,
          salesInvoiceId: sale.id,
          posted: false,
          postedAt: null,
          postedBy: null,
          reversalOfId: null,
          lines: { create: ledgerLines.map((line) => ({ ...line, currency: fx.functionalCurrency, exchangeRate: ONE })) }
        }
      });
      const postedAt = new Date();
      const ledger = await tx.ledgerEntry.update({ where: { id: draftLedger.id }, data: { posted: true, postedAt, postedBy: actorId! } });
      await recordDocumentSnapshot({
        tenantId: ctx.tenantId,
        documentType: 'sales',
        documentId: sale.id,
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
      await recordLedgerLineSnapshots({ tenantId: ctx.tenantId, ledgerEntryId: ledger.id, lines: functionalized.lines, originalCurrency: fx.originalCurrency, functionalCurrency: fx.functionalCurrency, exchangeRate: fx.exchangeRate, rateDate: fx.rateDate, rateSource: fx.rateSource }, tx);
      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: actorId,
          action: 'ledger.entry.posted',
          entity: 'LedgerEntry',
          entityId: ledger.id,
          before: { posted: false, source: 'sales', sourceId: sale.id, fiscalPeriod: sale.fiscalPeriod },
          after: { posted: true, postedAt: postedAt.toISOString(), postedBy: actorId, source: 'sales', sourceId: sale.id, fiscalPeriod: sale.fiscalPeriod, originalCurrency: fx.originalCurrency, functionalCurrency: fx.functionalCurrency, exchangeRate: fx.exchangeRate.toFixed(4), exchangeRateDate: fx.rateDate.toISOString(), exchangeRateSource: fx.rateSource, roundingAdjustment: functionalized.roundingAdjustment.toFixed(2), requestId: requestId(req) },
          ipAddress: ctx.ip || null,
          userAgent: ctx.userAgent || null
        }
      });
      ledgerEntryId = ledger.id;
    }
    const data = { ...sale, ledgerEntryId };
    await writeAudit({
      tenantId: ctx.tenantId, userId: requireActor(ctx), action: 'create',
      entity: 'salesInvoice', entityId: sale.id,
      after: JSON.parse(JSON.stringify(data)), ipAddress: ctx.ip, userAgent: ctx.userAgent
    }, tx);
    return { data, resourceType: 'SalesInvoice', resourceId: sale.id };
  });

  res.setHeader('Idempotency-Replayed', execution.replayed ? 'true' : 'false');
  if (execution.replayed) {
    await writeAudit({ tenantId: ctx.tenantId, userId: ctx.userId, action: 'idempotency.replay', entity: 'salesInvoice', entityId: (execution.data as any).id, after: { scope: 'sales.create', recordId: execution.recordId, originalRequestId: execution.originalRequestId, requestId: requestId(req) }, ipAddress: ctx.ip, userAgent: ctx.userAgent });
  }
  ok(res, execution.data, execution.responseCode);
}));

router.patch('/:id/cancel', requirePermission('sales.manage'), validateBody(cancellationSchema), asyncHandler(async (req, res) => {
  const ctx = context(req);
  const actorId = requireActor(ctx);
  const saleId = req.params.id;
  const scope = 'sales.cancel';

  const execution = await runFinancialIdempotentMutation({
    tenantId: ctx.tenantId,
    scope,
    key: idempotencyKey(req),
    request: { saleId, ...req.body },
    requestId: requestId(req),
    replay: async (tx, record) => {
      const resourceId = record.resourceId || saleId;
      const sale = await tx.salesInvoice.findFirst({ where: { id: resourceId, tenantId: ctx.tenantId }, include: { lines: true } });
      if (!sale) throw new HttpError(409, 'La anulación original ya no puede reconstruirse.', { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', scope });
      const reversal = await tx.ledgerEntry.findFirst({ where: { tenantId: ctx.tenantId, source: 'manual', sourceId: `sales-cancel:${sale.id}` } });
      return { sale, reversalId: reversal?.id || null, alreadyCancelled: true };
    }
  }, async (tx) => {
    const lockKey = `${scope}:${ctx.tenantId}:${saleId}`;
    await tx.$queryRaw<Array<{ locked: string | null }>>`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`;

    const sale = await tx.salesInvoice.findFirst({ where: { id: saleId, tenantId: ctx.tenantId }, include: { lines: true } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada.');
    if (sale.status === 'draft') throw new HttpError(409, 'Los borradores se eliminan; no se anulan.');

    const originals = await tx.ledgerEntry.findMany({
      where: { tenantId: ctx.tenantId, reversalOfId: null, OR: [{ source: 'sales', sourceId: sale.id }, { source: 'sales', salesInvoiceId: sale.id }] },
      include: { lines: true, reversedBy: true },
      orderBy: { createdAt: 'asc' }
    });
    if (originals.length > 1) throw new HttpError(409, 'La venta posee múltiples asientos originales. Requiere conciliación antes de anular para evitar un reverso ambiguo.');
    const original = originals[0] || null;
    const reversalSourceId = `sales-cancel:${sale.id}`;

    if (sale.status === 'cancelled') {
      const reversal = original?.reversedBy || await tx.ledgerEntry.findFirst({ where: { tenantId: ctx.tenantId, source: 'manual', sourceId: reversalSourceId } });
      return { data: { sale, reversalId: reversal?.id || null, alreadyCancelled: true }, resourceType: 'SalesInvoice', resourceId: sale.id };
    }
    if (!original) throw new HttpError(409, 'La venta emitida no posee un asiento contable original. Debe conciliarse antes de anular; no se permite cancelar sin efecto contable trazable.');
    if (!original.posted) throw new HttpError(409, 'El asiento original de la venta no está contabilizado. Resuelve el backfill/inconsistencia antes de anular.');

    const reversalFiscalPeriod = req.body.reversalFiscalPeriod || sale.fiscalPeriod;
    await assertPeriodOpen(ctx.tenantId, reversalFiscalPeriod, tx);
    let reversalId: string | null = original.reversedBy?.id || null;
    if (!reversalId) {
      const reversalLines = inverseLedgerLines(original.lines);
      const draftReversal = await tx.ledgerEntry.create({
        data: {
          tenantId: ctx.tenantId,
          date: req.body.reversalDate || new Date(),
          fiscalPeriod: reversalFiscalPeriod,
          description: `Reverso por anulación de venta ${sale.number}`,
          source: 'manual',
          sourceId: reversalSourceId,
          salesInvoiceId: sale.id,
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
          before: { originalId: original.id, fiscalPeriod: original.fiscalPeriod, source: 'sales' },
          after: { reversalId: reversal.id, reversalOfId: original.id, fiscalPeriod: reversalFiscalPeriod, postedAt: postedAt.toISOString(), source: 'sales-cancel', requestId: requestId(req) },
          ipAddress: ctx.ip || null,
          userAgent: ctx.userAgent || null
        }
      });
      reversalId = reversal.id;
    }
    const cancelled = await tx.salesInvoice.update({ where: { id: sale.id }, data: { status: 'cancelled' }, include: { lines: true } });
    const data = { sale: cancelled, reversalId, reversedEntries: [original.id], alreadyCancelled: false };
    await writeAudit({
      tenantId: ctx.tenantId, userId: actorId, action: 'cancel',
      entity: 'salesInvoice', entityId: sale.id,
      before: JSON.parse(JSON.stringify(sale)),
      after: JSON.parse(JSON.stringify({ ...data, reason: req.body.reason || 'Anulación solicitada desde Ventas', reversalFiscalPeriod })),
      ipAddress: ctx.ip, userAgent: ctx.userAgent
    }, tx);
    return { data, resourceType: 'SalesInvoice', resourceId: sale.id };
  });

  res.setHeader('Idempotency-Replayed', execution.replayed ? 'true' : 'false');
  if (execution.replayed) {
    await writeAudit({ tenantId: ctx.tenantId, userId: ctx.userId, action: 'idempotency.replay', entity: 'salesInvoice', entityId: saleId, after: { scope, recordId: execution.recordId, originalRequestId: execution.originalRequestId, requestId: requestId(req) }, ipAddress: ctx.ip, userAgent: ctx.userAgent });
  }
  ok(res, execution.data, execution.responseCode);
}));

router.delete('/:id', requirePermission('sales.manage'), asyncHandler(async (req, res) => {
  const ctx = context(req);
  const actorId = requireActor(ctx);
  const result = await prisma.$transaction(async tx => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM public."SalesInvoice"
      WHERE "tenantId"=${ctx.tenantId} AND "id"=${req.params.id}
      FOR UPDATE
    `;
    if (!locked.length) throw new HttpError(404, 'Venta no encontrada.');
    const sale = await tx.salesInvoice.findFirst({ where: { id: req.params.id, tenantId: ctx.tenantId }, include: { lines: true } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada.');
    if (sale.status !== 'draft') throw new HttpError(409, 'Solo se eliminan ventas en borrador. Las ventas emitidas deben anularse.');
    const dentalLinks = await tx.$queryRaw<Array<{ treatmentPlanId: string }>>`
      SELECT "treatmentPlanId" FROM public."DentalFinancialLink" WHERE "tenantId"=${ctx.tenantId} AND "salesInvoiceId"=${sale.id} LIMIT 1
    `;
    if (dentalLinks.length) throw new HttpError(409, 'El borrador está vinculado a un plan odontológico aceptado y conserva provenance financiera; no puede eliminarse desde Ventas.');
    const veterinaryLinks = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM public."VeterinaryFinancialCase" WHERE "tenantId"=${ctx.tenantId} AND "salesInvoiceId"=${sale.id} LIMIT 1
    `;
    if (veterinaryLinks.length) throw new HttpError(409, 'El borrador está vinculado al flujo financiero veterinario y conserva provenance de estimación, autorización, atención y consumos; no puede eliminarse desde Ventas.');
    await tx.salesInvoice.delete({ where: { id: sale.id } });
    await writeAudit({
      tenantId: ctx.tenantId, userId: actorId, action: 'delete-draft', entity: 'salesInvoice', entityId: sale.id,
      before: JSON.parse(JSON.stringify(sale)), ipAddress: ctx.ip, userAgent: ctx.userAgent
    }, tx);
    return { deleted: true, id: sale.id };
  });
  ok(res, result);
}));

export default router;
