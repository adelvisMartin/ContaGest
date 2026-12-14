import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRealBackendHarness, acceptCurrentLegalForSyntheticQaActor } from './support/real-backend-harness.ts';
import { signAccessToken } from '../backend/src/shared/auth/jwt.ts';

const PERMISSIONS=['clients.manage','purchases.manage','inventory.manage','taxes.export','sales.view','sales.manage','admin.manage','reports.view'];
const MODULES=['clientes','compras','inventario','tributos','historial','ventas','configuracion','reportes'];

function body(value:unknown){return{method:'POST',body:JSON.stringify(value)} satisfies RequestInit;}
function put(value:unknown){return{method:'PUT',body:JSON.stringify(value)} satisfies RequestInit;}

async function assertHidden(result:{response:Response;payload:any},foreignNeedles:string[]){
  assert.ok([403,404,409].includes(result.response.status),`unexpected status ${result.response.status}: ${JSON.stringify(result.payload)}`);
  const text=JSON.stringify(result.payload);
  for(const needle of foreignNeedles)assert.doesNotMatch(text,new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'));
}


type Harness=Awaited<ReturnType<typeof createRealBackendHarness>>;

async function createTenantActor(h:Harness,run:string,label:'a'|'b'){
  const tag=`QA641-${run}-${label}`;
  const tenant=await h.prisma.tenant.create({data:{rif:tag,name:`QA641 tenant-${label} ${run}`,plan:'enterprise',status:'active'}});
  const user=await h.prisma.userProfile.create({data:{tenantId:tenant.id,email:`${tag.toLowerCase()}@example.test`,fullName:tag,status:'active'}});
  const role=await h.prisma.role.create({data:{tenantId:tenant.id,name:`${tag}-role`,system:false}});
  for(const key of PERMISSIONS){
    const permission=await h.prisma.permission.findUniqueOrThrow({where:{key}});
    await h.prisma.rolePermission.create({data:{roleId:role.id,permissionId:permission.id}});
  }
  await h.prisma.userRole.create({data:{userId:user.id,roleId:role.id}});
  // Provision a distinct commercial entitlement chain per actor. No
  // platform grant, dev headers, auth mocks or shared license.
  const customerId=randomUUID(),subscriptionId=randomUUID(),licenseId=randomUUID();
  await h.prisma.$transaction(async tx=>{
    await tx.$executeRaw`
      INSERT INTO public."CustomerAccount" ("id","legalName","rif","segment","status","metadata","createdAt","updatedAt")
      VALUES (${customerId},${tag},${tag},'qa','active','{}'::jsonb,now(),now())
    `;
    await tx.$executeRaw`
      INSERT INTO public."Subscription" ("id","customerAccountId","planCode","customerSegment","billingCycle","currency","amount","status","startsAt","maxTenants","maxUsers","supportLevel","metadata","createdAt","updatedAt")
      VALUES (${subscriptionId},${customerId},'enterprise','qa','monthly','USD',1,'active',now(),1,1,'standard','{}'::jsonb,now(),now())
    `;
    await tx.$executeRaw`
      INSERT INTO public."SubscriptionTenant" ("id","subscriptionId","tenantId","status","createdAt","updatedAt")
      VALUES (${randomUUID()},${subscriptionId},${tenant.id},'active',now(),now())
    `;
    await tx.$executeRaw`
      INSERT INTO public."LicenseKey" ("id","tenantId","userId","userEmail","plan","keyHash","keyPreview","modules","expiresAt","status","subscriptionId","createdAt","updatedAt")
      VALUES (${licenseId},${tenant.id},${user.id},${user.email},'enterprise',
        ${createHash('sha256').update(licenseId).digest('hex')},${tag},${JSON.stringify(MODULES)}::jsonb,
        ${new Date(Date.now()+86400000)},'active',${subscriptionId},now(),now())
    `;
  });
  const token=await h.issueSessionTokenFor(user,tenant.id);
  await acceptCurrentLegalForSyntheticQaActor(h,token);
  const client=await h.prisma.client.create({data:{tenantId:tenant.id,rif:`${tag}-C`,name:`${tag} client`}});
  const supplier=await h.prisma.supplier.create({data:{tenantId:tenant.id,rif:`${tag}-S`,name:`${tag} supplier`}});
  const product=await h.prisma.product.create({data:{tenantId:tenant.id,sku:`${tag}-P`,name:`${tag} product`,cost:10,price:20}});
  const period=await h.prisma.taxPeriod.create({data:{tenantId:tenant.id,period:'2099-03',status:'open'}});
  return {tenant,user,role,token,client,supplier,product,period,tag};
}

test('641 real PostgreSQL/API: two licensed non-platform tenants cannot observe or mutate each other',async(t)=>{
  const harness=await createRealBackendHarness();
  // Legal/audit evidence is protected by FK. The local verification runner
  // drops this isolated database in finally; release real sessions first.
  t.after(async()=>{await harness.close();});
  const run=randomUUID();
  const a=await createTenantActor(harness,run,'a');
  const b=await createTenantActor(harness,run,'b');
  const directions=[[a,b],[b,a]] as const;
  assert.notEqual(a.tenant.id,b.tenant.id);
  assert.notEqual(a.tenant.id,harness.tenant.id);
  assert.notEqual(b.tenant.id,harness.tenant.id);

  await t.test('both actors are authenticated and licensed for their own data, not platform administrators',async()=>{
    for(const [own,foreign] of directions){
      assert.equal((await harness.ok(`/clients/${own.client.id}`,{},own.token)).id,own.client.id);
      assert.equal((await harness.ok(`/products/${own.product.id}`,{},own.token)).id,own.product.id);
      assert.equal((await harness.ok(`/tax-periods/${own.period.id}`,{},own.token)).id,own.period.id);
      await harness.status('/clients',401,{},signAccessToken(own.user,own.tenant.id));
      await harness.status('/clients',401,{},'');
      await assert.rejects(harness.issueSessionTokenFor(own.user,foreign.tenant.id),/active user of the fixture tenant/);
    }
  });

  await t.test('CRUD IDOR/list/search/update/delete stay tenant scoped in both directions',async()=>{
    for(const [own,foreign] of directions){
      const path=`/clients/${foreign.client.id}`;
      for(const options of [{},put({name:'MUTATION MUST NOT HAPPEN'}),{method:'DELETE'}]){
        const result=await harness.status(path,404,options,own.token);
        await assertHidden(result,[foreign.client.id,foreign.tenant.id]);
      }
      const list=await harness.ok('/clients?q=QA641',{},own.token);
      assert.ok(Array.isArray(list));
      assert.ok(list.some((row:any)=>row.id===own.client.id));
      assert.ok(!JSON.stringify(list).includes(foreign.client.id));
      const unchanged=await harness.prisma.client.findUniqueOrThrow({where:{id:foreign.client.id}});
      assert.equal(unchanged.name,foreign.client.name);
    }
  });

  await t.test('client-supplied tenantId is rejected; valid creates use the signed tenant',async()=>{
    for(const [own,foreign] of directions){
      const payload={rif:`${own.tag}-SPOOF`,name:'QA tenant authority'};
      await harness.status('/clients',422,body({...payload,tenantId:foreign.tenant.id}),own.token);
      assert.equal(await harness.prisma.client.count({where:{rif:payload.rif}}),0);
      const created=await harness.ok('/clients',body(payload),own.token);
      const stored=await harness.prisma.client.findUniqueOrThrow({where:{id:created.id}});
      assert.equal(stored.tenantId,own.tenant.id);
    }
  });

  await t.test('nested sales/purchase references reject foreign ids generically in both directions',async()=>{
    for(const [own,foreign] of directions){
      const cases=[
        {path:'/sales',relation:'clientId',ownId:own.client.id,foreignId:foreign.client.id,amountKey:'unitPrice'},
        {path:'/purchases',relation:'supplierId',ownId:own.supplier.id,foreignId:foreign.supplier.id,amountKey:'unitCost'}
      ];
      for(const item of cases){
        for(const kind of ['parent','product'] as const){
          const number=`${own.tag}-${item.amountKey}-${kind}`;
          const payload={number,fiscalPeriod:'2099-03',status:'draft',
            [item.relation]:kind==='parent'?item.foreignId:item.ownId,
            lines:[{productId:kind==='product'?foreign.product.id:own.product.id,
              description:'QA cross-tenant reference',quantity:'1',[item.amountKey]:'10.00',taxRate:'16'}]};
          const result=await harness.status(item.path,409,body(payload),own.token);
          assert.equal(result.payload?.error?.details?.code||result.payload?.details?.code,'CROSS_TENANT_REFERENCE');
          await assertHidden(result,[item.foreignId,foreign.product.id,foreign.tenant.id]);
          const where={tenantId:own.tenant.id,number};
          const count=item.path==='/sales'?await harness.prisma.salesInvoice.count({where}):await harness.prisma.purchaseInvoice.count({where});
          assert.equal(count,0,'Rejected cross-tenant command persisted an invoice');
        }
      }
    }
  });

  await t.test('real fiscal-period read route is tenant-scoped in both directions',async()=>{
    for(const [own,foreign] of directions){
      const result=await harness.status(`/tax-periods/${foreign.period.id}`,404,{},own.token);
      await assertHidden(result,[foreign.period.id,foreign.tenant.id]);
      const list=await harness.ok('/tax-periods',{},own.token);
      assert.ok(list.some((row:any)=>row.id===own.period.id));
      assert.ok(!JSON.stringify(list).includes(foreign.period.id));
    }
  });

  await t.test('PostgreSQL composite FK rejects direct parent reference in both directions',async()=>{
    for(const [own,foreign] of directions){
      const id=randomUUID();
      await assert.rejects(harness.prisma.$executeRaw`
        INSERT INTO public."SalesInvoice" ("id","tenantId","clientId","number","fiscalPeriod","currency","exchangeRate","subtotal","iva","igtf","islrRetention","total","status","createdAt","updatedAt")
        VALUES (${id},${own.tenant.id},${foreign.client.id},${own.tag+'-RAW'},'2099-03','VES',1,0,0,0,0,0,'draft',now(),now())
      `,(error:any)=>error?.code==='P2003'||error?.meta?.code==='23503');
      assert.equal(await harness.prisma.salesInvoice.count({where:{id}}),0);
    }
  });

  await t.test('RBAC role lookup cannot target a role owned by the other tenant',async()=>{
    for(const [own,foreign] of directions){
      const before=await harness.prisma.rolePermission.count({where:{roleId:foreign.role.id}});
      const result=await harness.status(`/rbac/roles/${encodeURIComponent(foreign.role.name)}/permissions`,404,put({permissionKeys:['reports.view']}),own.token);
      await assertHidden(result,[foreign.role.id,foreign.tenant.id]);
      assert.equal(await harness.prisma.rolePermission.count({where:{roleId:foreign.role.id}}),before);
    }
  });
});
