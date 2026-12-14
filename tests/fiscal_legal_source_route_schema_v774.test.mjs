import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('#774 merging taxpayer profiles keeps the fiscal legal-source creation validator', () => {
  const routes = readFileSync(new URL('../backend/src/modules/fiscal/fiscal.routes.ts', import.meta.url), 'utf8');
  assert.match(routes, /const taxpayerProfileDraftSchema = z\.object\(/);
  assert.match(routes, /const fiscalLegalSourceSchema = z\.object\(/);
  assert.match(routes, /router\.post\('\/legal-sources', requirePermission\('fiscal\.close'\), validateBody\(fiscalLegalSourceSchema\)/);
  assert.match(routes, /contentSha256: z\.string\(\)\.regex\(\/\^\[0-9a-f\]\{64\}\$\/i\)/);
});


test('#1413 profile version allocation retains its tenant lock and reviewed source resolution',()=>{
  const repo=readFileSync(new URL('../backend/src/modules/fiscal/taxpayer-profile.repository.ts',import.meta.url),'utf8');
  const capture=repo.slice(repo.indexOf('export async function captureTaxpayerProfileDraft'),repo.indexOf('export async function getEffectiveTaxpayerProfile'));
  const lock=capture.indexOf('pg_advisory_xact_lock');
  assert.ok(lock>=0&&lock<capture.indexOf('MAX("version")'));
  assert.match(capture,/pg_advisory_xact_lock\(hashtextextended\(\$\{'tax-profile:'\+context\.tenantId\},774\)\)::text/);
  const resolve=repo.slice(repo.indexOf('export async function getEffectiveTaxpayerProfile'),repo.indexOf('export async function transitionTaxpayerProfile'));
  assert.match(resolve,/SELECT p\.\*, EXISTS \(/);
  assert.match(resolve,/s\."tenantId"=p\."tenantId" AND s\."id"=p\."legalSourceId"/);
  assert.match(resolve,/s\."status"='REVIEWED'/);
  assert.match(resolve,/s\."reference"=p\."sourceReference"/);
  assert.match(resolve,/s\."contentSha256"=p\."sourceContentSha256"/);
  assert.match(resolve,/WHERE p\."tenantId"=\$\{tenantId\} AND p\."status"='ACTIVE'/);
  assert.match(resolve,/resolveActiveTaxpayerProfile\(profiles,\{tenantId,rif:tenant\.rif,at\}\)/);
  assert.match(resolve,/row\.id===resolved\.id&&row\.sourceVerified===true/);
  assert.match(resolve,/const \{sourceVerified,\.\.\.profile\}=row/);
});
