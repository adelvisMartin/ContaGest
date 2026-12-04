import { createHash } from 'node:crypto';

// Canonical relative prefixes: the IP and authenticated actor limits must
// cover the same expensive operations, not drift as new routers are added.
export const EXPENSIVE_API_ROUTE_PREFIXES = Object.freeze(['/ai', '/exports', '/imports', '/reports', '/payables']);
const VERIFIED_MODES = new Set(['backend-cookie', 'backend-jwt', 'supabase']);

/** Only call with requestContext's server-verified identity, never headers or body. */
export function authenticatedExpensiveRateKey(context) {
  if (!context || !VERIFIED_MODES.has(context.authMode)) return null;
  const { tenantId, userId } = context;
  if ([tenantId, userId].some(id => typeof id !== 'string' || !id || id.length > 128)) return null;
  // Session rotation and different source IPs do not reset the actor's bucket.
  // JSON tuple prevents ambiguous concatenation; do not expose IDs in logs/headers.
  return createHash('sha256').update(JSON.stringify([tenantId, userId])).digest('hex');
}
