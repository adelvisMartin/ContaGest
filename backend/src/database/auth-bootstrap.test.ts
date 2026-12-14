import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBootstrapRegistrationConflict,
  registerTenantBootstrap,
  resolveCoordinateChallengeBootstrapIdentity,
  resolveLoginBootstrapIdentity,
  resolveSupabaseBootstrapIdentity
} from './auth-bootstrap.js';

function fakeDb(rows: unknown[]) {
  const calls: unknown[][] = [];
  return {
    calls,
    db: {
      async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
        calls.push(values);
        return rows;
      }
    } as any
  };
}

test('login bootstrap adapter exposes only the minimal identity row and preserves server parameters', async () => {
  const { db, calls } = fakeDb([{
    tenant_id: '11111111-1111-4111-8111-111111111111',
    user_profile_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    password_hash: 'hash-a'
  }]);

  const result = await resolveLoginBootstrapIdentity(' J-10000000-1 ', ' OWNER@EXAMPLE.TEST ', db);

  assert.deepEqual(result, {
    tenantId: '11111111-1111-4111-8111-111111111111',
    userProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    passwordHash: 'hash-a'
  });
  assert.deepEqual(calls, [[' J-10000000-1 ', ' OWNER@EXAMPLE.TEST ']]);
  assert.deepEqual(Object.keys(result!).sort(), ['passwordHash','tenantId','userProfileId']);
});

test('bootstrap identity adapters return null when the private authority resolves no row', async () => {
  const login = fakeDb([]);
  const supabase = fakeDb([]);
  const coordinate = fakeDb([]);
  assert.equal(await resolveLoginBootstrapIdentity('J-404', 'nobody@example.test', login.db), null);
  assert.equal(await resolveSupabaseBootstrapIdentity('auth-missing', supabase.db), null);
  assert.equal(await resolveCoordinateChallengeBootstrapIdentity('00000000-0000-4000-8000-000000000000', coordinate.db), null);
});

test('supabase bootstrap accepts only provider user id and returns tenant/profile identity', async () => {
  const { db, calls } = fakeDb([{
    tenant_id: '11111111-1111-4111-8111-111111111111',
    user_profile_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  }]);

  const result = await resolveSupabaseBootstrapIdentity('supabase-a', db);
  assert.deepEqual(result, {
    tenantId: '11111111-1111-4111-8111-111111111111',
    userProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  });
  assert.deepEqual(calls, [['supabase-a']]);
});

test('coordinate challenge bootstrap accepts only the opaque challenge id and returns tenant/profile identity', async () => {
  const { db, calls } = fakeDb([{
    tenant_id: '11111111-1111-4111-8111-111111111111',
    user_profile_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  }]);

  const challengeId = '12345678-1234-4234-8234-123456789abc';
  const result = await resolveCoordinateChallengeBootstrapIdentity(challengeId, db);
  assert.deepEqual(result, {
    tenantId: '11111111-1111-4111-8111-111111111111',
    userProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  });
  assert.deepEqual(calls, [[challengeId]]);
  assert.deepEqual(Object.keys(result!).sort(), ['tenantId','userProfileId']);
});

test('registration bootstrap maps only newly-created ids and forwards application inputs', async () => {
  const { db, calls } = fakeDb([{
    tenant_id: '33333333-3333-4333-8333-333333333333',
    user_profile_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  }]);

  const result = await registerTenantBootstrap({
    tenantRif: 'J-30000000-3',
    tenantName: 'Tenant C',
    legalName: 'Tenant C Legal',
    plan: 'enterprise',
    email: 'admin@tenant-c.test',
    fullName: 'Admin C',
    passwordHash: 'bcrypt-hash-c'
  }, db);

  assert.deepEqual(result, {
    tenantId: '33333333-3333-4333-8333-333333333333',
    userProfileId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  });
  assert.deepEqual(calls, [[
    'J-30000000-3',
    'Tenant C',
    'Tenant C Legal',
    'enterprise',
    'admin@tenant-c.test',
    'Admin C',
    'bcrypt-hash-c'
  ]]);
});

test('registration conflict classifier recognizes only the narrow database conflict contract', () => {
  assert.equal(isBootstrapRegistrationConflict(new Error('CONTAGEST_BOOTSTRAP_REGISTRATION_CONFLICT')), true);
  assert.equal(isBootstrapRegistrationConflict({ code:'P2010', meta:{ code:'23505', message:'CONTAGEST_BOOTSTRAP_REGISTRATION_CONFLICT' } }), true);
  assert.equal(isBootstrapRegistrationConflict({ code:'23505', message:'other unique violation' }), false);
  assert.equal(isBootstrapRegistrationConflict(new Error('connection reset')), false);
});

test('only the registration RPC converts a redacted PostgreSQL uniqueness error to its conflict marker', async () => {
  const input = {
    tenantRif:'J-10000000-1', tenantName:'Synthetic QA', plan:'enterprise',
    email:'qa@example.test', fullName:'QA User', passwordHash:'synthetic-hash'
  };
  const prismaError = Object.assign(new Error('Unique constraint failed: '), {
    code:'P2010', meta:{ code:'23505', message:'Unique constraint failed: ' }
  });
  const db = { async $queryRaw() { throw prismaError; } } as any;
  assert.equal(isBootstrapRegistrationConflict(prismaError), false);
  await assert.rejects(registerTenantBootstrap(input, db), isBootstrapRegistrationConflict);
  await assert.rejects(resolveLoginBootstrapIdentity(input.tenantRif, input.email, db),
    (error:unknown) => error === prismaError);

  for (const sqlstate of ['23503','42883']) {
    const failure = Object.assign(new Error('Database error'), { code:'P2010', meta:{ code:sqlstate } });
    const failingDb = { async $queryRaw() { throw failure; } } as any;
    await assert.rejects(registerTenantBootstrap(input, failingDb), (error:unknown) => error === failure);
  }
});
