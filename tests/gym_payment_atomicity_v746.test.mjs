import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const routes=readFileSync(new URL('../backend/src/modules/verticals/gym-extended.routes.ts',import.meta.url),'utf8');
const payment=routes.split("router.post('/gym/payments'")[1]
  .split("router.get('/gym/classes/:classId/bookings'")[0];

test('#746 payment and membership balance persist in one transaction',()=>{
  const transaction=payment.indexOf('runFinancialIdempotentMutation({');
  const lock=payment.indexOf('FOR UPDATE');
  const insert=payment.indexOf('INSERT INTO public."GymPayment"');
  const update=payment.indexOf('UPDATE public."GymMembership"');
  const returnRow=payment.indexOf("return {data:created,resourceType:'GymPayment'");
  assert.ok(transaction>=0&&lock>transaction&&insert>lock&&update>insert&&returnRow>update);
  assert.match(payment,/await tx\.\$queryRawUnsafe/);
  assert.match(payment,/await tx\.\$executeRawUnsafe/);
  assert.match(payment,/if \(changed !== 1\)/);
  assert.doesNotMatch(payment,/await prisma\.\$(?:queryRawUnsafe|executeRawUnsafe)/);
});

test('#746 cannot apply a membership payment outside its tenant and member',()=>{
  assert.match(payment,/SELECT "id" FROM public\."GymMember" WHERE "tenantId"=\$1 AND "id"=\$2 FOR SHARE/);
  assert.match(payment,/if \(memberRows.length !== 1\)/);
  assert.match(payment,/WHERE "id"=\$1 AND "tenantId"=\$2 AND "memberId"=\$3 FOR UPDATE/);
  assert.match(payment,/WHERE "id"=\$1 AND "tenantId"=\$3 AND "memberId"=\$4/);
  assert.match(payment,/if \(!membershipRows\.length\)/);
  assert.match(payment,/throw new HttpError\(404/);
});

test('#746 pending/refunded/void entries do not decrement the membership',()=>{
  assert.match(payment,/body\.membershipId && body\.status === 'paid'/);
  assert.match(payment,/SET "balance"="balance"-\$2/);
  assert.match(payment,/AND "balance">=\$2/);
  assert.doesNotMatch(payment,/GREATEST\(0,"balance"/);
  assert.match(payment,/responseCode:201/);
  assert.match(payment,/ok\(res,execution\.data,execution\.replayed \? 200 : execution\.responseCode\)/);
  assert.match(payment,/\}, async tx => \{/);
});


test('#746 overpayment must roll back the inserted payment instead of hiding the excess',()=>{
  const insert=payment.indexOf('INSERT INTO public."GymPayment"');
  const update=payment.indexOf('UPDATE public."GymMembership"');
  const guard=payment.indexOf('AND "balance">=$2');
  const fail=payment.indexOf('if (changed !== 1)');
  const done=payment.indexOf("return {data:created,resourceType:'GymPayment'");
  assert.ok(insert>0&&update>insert&&guard>update&&fail>guard&&done>fail);
  assert.match(payment,/throw new HttpError\(409, 'El pago excede el saldo pendiente o la membresía cambió\.'/);
  assert.match(payment,/body\.membershipId && body\.status === 'paid'/);
});
