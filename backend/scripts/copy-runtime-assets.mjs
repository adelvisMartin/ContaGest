import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, '..');
// tsc does not emit these hand-authored runtime JavaScript modules.
// Keep this explicit production allowlist in sync with source imports (never copy test files).
const assets = [
  { source: 'src/modules/assets/straight-line-schedule.mjs', target: 'dist/src/modules/assets/straight-line-schedule.mjs' },
  { source: 'src/modules/bank-reconciliation/bank-closing-readiness.mjs', target: 'dist/src/modules/bank-reconciliation/bank-closing-readiness.mjs' },
  { source: 'src/modules/bank-reconciliation/camt-date-fields.mjs', target: 'dist/src/modules/bank-reconciliation/camt-date-fields.mjs' },
  { source: 'src/modules/bank-reconciliation/camt-direction.mjs', target: 'dist/src/modules/bank-reconciliation/camt-direction.mjs' },
  { source: 'src/modules/collaboration/collaboration-case-policy.mjs', target: 'dist/src/modules/collaboration/collaboration-case-policy.mjs' },
  { source: 'src/modules/crm/client-match-preflight.mjs', target: 'dist/src/modules/crm/client-match-preflight.mjs' },
  { source: 'src/modules/crm/crm-domain.mjs', target: 'dist/src/modules/crm/crm-domain.mjs' },
  { source: 'src/modules/crm/crm-forecast.mjs', target: 'dist/src/modules/crm/crm-forecast.mjs' },
  { source: 'src/modules/crm/crm-lead-stage.mjs', target: 'dist/src/modules/crm/crm-lead-stage.mjs' },
  { source: 'src/modules/crm/crm-lead-store.mjs', target: 'dist/src/modules/crm/crm-lead-store.mjs' },
  { source: 'src/modules/crm/crm-opportunity-stage.mjs', target: 'dist/src/modules/crm/crm-opportunity-stage.mjs' },
  { source: 'src/modules/crm/crm-opportunity-store.mjs', target: 'dist/src/modules/crm/crm-opportunity-store.mjs' },
  { source: 'src/modules/documents/posted-document-transition.mjs', target: 'dist/src/modules/documents/posted-document-transition.mjs' },
  { source: 'src/modules/entitlements/customer-rights-pagination.mjs', target: 'dist/src/modules/entitlements/customer-rights-pagination.mjs' },
  { source: 'src/modules/entitlements/entitlement-eligibility-policy.mjs', target: 'dist/src/modules/entitlements/entitlement-eligibility-policy.mjs' },
  { source: 'src/modules/entitlements/entitlement-ledger-projection.mjs', target: 'dist/src/modules/entitlements/entitlement-ledger-projection.mjs' },
  { source: 'src/modules/finance/asset-straight-line-schedule.mjs', target: 'dist/src/modules/finance/asset-straight-line-schedule.mjs' },
  { source: 'src/modules/finance/dental-lab-fulfillment-preflight.mjs', target: 'dist/src/modules/finance/dental-lab-fulfillment-preflight.mjs' },
  { source: 'src/modules/finance/open-item-ageing-projection.mjs', target: 'dist/src/modules/finance/open-item-ageing-projection.mjs' },
  { source: 'src/modules/finance/posted-document-lifecycle.mjs', target: 'dist/src/modules/finance/posted-document-lifecycle.mjs' },
  { source: 'src/modules/imports/delimitedImportParser.mjs', target: 'dist/src/modules/imports/delimitedImportParser.mjs' },
  { source: 'src/modules/imports/master-export-fields.mjs', target: 'dist/src/modules/imports/master-export-fields.mjs' },
  { source: 'src/modules/integrations/webhook-ingress-gate.mjs', target: 'dist/src/modules/integrations/webhook-ingress-gate.mjs' },
  { source: 'src/modules/notifications/notification-provider-ack.mjs', target: 'dist/src/modules/notifications/notification-provider-ack.mjs' },
  { source: 'src/modules/portability/product-csv-import-preview.mjs', target: 'dist/src/modules/portability/product-csv-import-preview.mjs' },
  { source: 'src/modules/purchases/procurement-reception-preflight.mjs', target: 'dist/src/modules/purchases/procurement-reception-preflight.mjs' },
  { source: 'src/modules/reports/kpi-page-reconciliation.mjs', target: 'dist/src/modules/reports/kpi-page-reconciliation.mjs' },
  { source: 'src/modules/service-catalog/service-public-projection.mjs', target: 'dist/src/modules/service-catalog/service-public-projection.mjs' },
  { source: 'src/modules/verticals/gym-ingredient-filters.mjs', target: 'dist/src/modules/verticals/gym-ingredient-filters.mjs' },
  { source: 'src/modules/verticals/gym-meal-clock.mjs', target: 'dist/src/modules/verticals/gym-meal-clock.mjs' },
  { source: 'src/modules/verticals/gym-membership-transition.mjs', target: 'dist/src/modules/verticals/gym-membership-transition.mjs' },
  { source: 'src/modules/verticals/gym-payment-amount.mjs', target: 'dist/src/modules/verticals/gym-payment-amount.mjs' },
  { source: 'src/modules/verticals/gym-performance-adherence.mjs', target: 'dist/src/modules/verticals/gym-performance-adherence.mjs' },
  { source: 'src/modules/verticals/gym-performance-day.mjs', target: 'dist/src/modules/verticals/gym-performance-day.mjs' },
  { source: 'src/modules/verticals/gym-performance-estimate.mjs', target: 'dist/src/modules/verticals/gym-performance-estimate.mjs' },
  { source: 'src/modules/verticals/veterinary-hospitalization-policy.mjs', target: 'dist/src/modules/verticals/veterinary-hospitalization-policy.mjs' },
  { source: 'src/modules/verticals/veterinary-microchip-ownership.mjs', target: 'dist/src/modules/verticals/veterinary-microchip-ownership.mjs' },
  { source: 'src/modules/verticals/veterinary-treatment-projection.mjs', target: 'dist/src/modules/verticals/veterinary-treatment-projection.mjs' },
  { source: 'src/shared/contracts/accessManifestRuntime.js', target: 'dist/src/shared/contracts/accessManifestRuntime.js' },
  { source: 'src/shared/http-query-pagination.mjs', target: 'dist/src/shared/http-query-pagination.mjs' },
  { source: 'src/shared/middleware/authenticated-expensive-rate.policy.mjs', target: 'dist/src/shared/middleware/authenticated-expensive-rate.policy.mjs' },
  { source: 'src/shared/middleware/cors-origin.policy.mjs', target: 'dist/src/shared/middleware/cors-origin.policy.mjs' }
];

for (const asset of assets) {
  const source = resolve(backendRoot, asset.source);
  const target = resolve(backendRoot, asset.target);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);
}

console.log(`[backend-build] copied ${assets.length} runtime asset(s)`);
