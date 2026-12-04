import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { canonicalCorsOrigin } from '../backend/src/shared/middleware/cors-origin.policy.mjs';
import { authenticatedExpensiveRateKey, EXPENSIVE_API_ROUTE_PREFIXES } from '../backend/src/shared/middleware/authenticated-expensive-rate.policy.mjs';

const security = readFileSync(new URL('../backend/src/shared/middleware/security.ts', import.meta.url),'utf8');
const context = readFileSync(new URL('../backend/src/shared/middleware/context.ts', import.meta.url),'utf8');

test('#1364 accepts only canonical CORS origins, not full URLs or credentials',()=>{
  assert.equal(canonicalCorsOrigin('https://erp.example.org'), 'https://erp.example.org');
  assert.equal(canonicalCorsOrigin('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
  for(const invalid of [
    'https://erp.example.org/tenant/a', 'https://erp.example.org?access_token=x',
    'https://erp.example.org/#fragment', 'https://u:p@erp.example.org',
    'javascript:alert(1)', 'file:///etc/passwd', 'null', 'https://erp.example.org\n',
    'https://erp.example.org:invalid',
    // WHATWG URL normalization must not turn non-Origin URLs into allowed
    // Origin headers (including dot segments, whitespace, or default ports).
    'https://erp.example.org/', 'https://erp.example.org/./',
    'https://erp.example.org/%2e%2e', 'https://erp.example.org/%2e',
    ' https://erp.example.org ', 'https://erp.example.org:443',
    'HTTPS://erp.example.org', 'https://ERP.EXAMPLE.ORG',
    '', 12
  ]) {
    assert.equal(canonicalCorsOrigin(invalid), '', JSON.stringify(invalid));
  }
});

test('#720 cookie session never inherits bearer CSRF exemption',()=>{
  const start=security.indexOf('export function csrfProtection(');
  const end=security.indexOf('export function securityResponseHeaders(',start);
  assert.ok(start>=0&&end>start);
  const scope=security.slice(start,end);
  assert.match(scope,/readCookie\(req, COOKIE_NAMES\.access\)/);
  assert.match(scope,/readCookie\(req, COOKIE_NAMES\.refresh\)/);
  assert.match(scope,/if \(!accessCookie && !refreshCookie\) return next\(\)/);
  assert.match(scope,/timingSafeTextEqual\(cookieToken, headerToken\)/);
  assert.doesNotMatch(scope,/req\.header\('authorization'\)|if \(\/\^Bearer/);
  assert.match(context,/const cookieMode = auth\.mode === 'cookie'/);
  assert.match(context,/validateCsrfAgainstSession\(/);
});

test('#1364 CORS rejects noncanonical origins and does not reflect the untrusted header',()=>{
  assert.match(security,/\.map\(canonicalCorsOrigin\)/);
  assert.match(security,/allowedOrigins\.has\(canonicalCorsOrigin\(origin\)\)/);
  assert.doesNotMatch(security,/Origen CORS no permitido:\s*\$\{origin\}/);
});

test('#1364 actor quota is independent of IP/session and isolated by verified tenant and user',()=>{
  const ctx={authMode:'backend-jwt',tenantId:'a',userId:'b',sessionId:'1',ip:'192.0.2.1'};
  const key=authenticatedExpensiveRateKey(ctx);
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.equal(authenticatedExpensiveRateKey({...ctx,authMode:'backend-cookie',sessionId:'2',ip:'192.0.2.2'}),key);
  assert.notEqual(authenticatedExpensiveRateKey({...ctx,tenantId:'c'}),key);
  assert.notEqual(authenticatedExpensiveRateKey({...ctx,userId:'d'}),key);
  assert.notEqual(authenticatedExpensiveRateKey({...ctx,tenantId:'ab',userId:'c'}),
    authenticatedExpensiveRateKey({...ctx,tenantId:'a',userId:'bc'}));
  for(const bad of [null,{}, {...ctx,authMode:'development'}, {...ctx,authMode:'anonymous'},
    {...ctx,userId:''}, {...ctx,tenantId:['a']}, {...ctx,tenantId:'x'.repeat(129)}]) {
    assert.equal(authenticatedExpensiveRateKey(bad),null);
  }
});
test('#720/#1364 rate limits share route scope and verified actor authority',()=>{
  const app=readFileSync(new URL('../backend/src/app.ts',import.meta.url),'utf8');
  const router=readFileSync(new URL('../backend/src/modules/index.ts',import.meta.url),'utf8');
  assert.deepEqual(EXPENSIVE_API_ROUTE_PREFIXES,['/ai','/exports','/imports','/reports','/payables']);
  assert.match(app,/EXPENSIVE_API_ROUTE_PREFIXES\.map\(prefix => '\/api\/v1' \+ prefix\)/);
  assert.match(app,/mutationRateLimit, requestContext, tenantReferenceGuard, apiRoutes/);
  assert.match(router,/router\.use\(\[\.\.\.EXPENSIVE_API_ROUTE_PREFIXES\], authenticatedExpensiveRateLimit\)/);
  assert.match(security,/handler: rateLimitHandler\('authenticated_expensive_operation'\)/);
  assert.match(security,/exposedHeaders: \[[^\n]*'Retry-After'/);
});
