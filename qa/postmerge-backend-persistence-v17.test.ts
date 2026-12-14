import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../backend/src/database/prisma.ts';
import { createRealBackendHarness } from './support/real-backend-harness.ts';

const QA_TENANT_RIF='00000000';
const ADMIN_EMAIL='admin@erp.local';
const QA_USER_EMAIL='qa58x5.20260825@demo.local';
const RUN=`QA58X5-${Date.now().toString(36).toUpperCase()}`;

function unwrap(payload:any){return payload?.data ?? payload;}

async function request(base:string,token:string,path:string,options:RequestInit={}){
  const headers=new Headers(options.headers||{});
  headers.set('authorization',`Bearer ${token}`);
  headers.set('x-forwarded-for',`10.58.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`);
  if(options.body&&!headers.has('content-type'))headers.set('content-type','application/json');
  const response=await fetch(`${base}/api/v1${path}`,{...options,headers});
  const text=await response.text();
  let payload:any={};
  try{payload=text?JSON.parse(text):{};}catch{payload={message:text};}
  return{response,payload,data:unwrap(payload)};
}

async function expectOk(base:string,token:string,path:string,options:RequestInit={}){
  const result=await request(base,token,path,options);
  assert.equal(result.response.ok,true,`${options.method||'GET'} ${path} -> ${result.response.status}: ${JSON.stringify(result.payload)}`);
  assert.notEqual(result.payload?.ok,false,`${path} returned ok=false`);
  return result.data;
}

async function expectStatus(base:string,token:string,path:string,status:number,options:RequestInit={}){
  const result=await request(base,token,path,options);
  assert.equal(result.response.status,status,`${options.method||'GET'} ${path} expected ${status}, got ${result.response.status}: ${JSON.stringify(result.payload)}`);
  return result;
}

type CrudFixture = {
  base: string;
  token: string;
  path: '/clients' | '/suppliers' | '/products' | '/bank-accounts' | '/tax-periods';
  create: Record<string, unknown>;
  update?: Record<string, unknown>;
  identity: (row: any) => boolean;
  immutable?: boolean;
  nonDeletable?: boolean;
};

async function assertCrud({base,token,path,create,update,identity,immutable=false,nonDeletable=false}: CrudFixture) {
  let id='';
  try {
    // Generic CRUD rejects mass-assignment, even when the caller's token is valid.
    await expectStatus(base,token,path,422,{
      method:'POST',body:JSON.stringify({...create,tenantId:'demo-tenant'})
    });
    const created=await expectOk(base,token,path,{method:'POST',body:JSON.stringify(create)});
    id=String(created.id||'');
    assert.ok(id,`${path}: create did not return id`);
    assert.ok(created.tenantId && created.tenantId!=='demo-tenant',`${path}: create resolved an untrusted tenant`);
    const byId=await expectOk(base,token,`${path}/${encodeURIComponent(id)}`);
    assert.equal(String(byId.id),id,`${path}: read-after-create mismatch`);
    assert.ok(identity(byId),`${path}: persisted identity fields do not match create`);

    if (immutable) {
      await expectStatus(base,token,`${path}/${encodeURIComponent(id)}`,405,{
        method:'PUT',body:JSON.stringify({status:'review'})
      });
    } else if (update) {
      const updated=await expectOk(base,token,`${path}/${encodeURIComponent(id)}`,{
        method:'PUT',body:JSON.stringify(update)
      });
      assert.equal(String(updated.id),id,`${path}: update changed identity`);
      for(const [key,value] of Object.entries(update)) {
        if (['price','cost','taxRate','balance'].includes(key))
          assert.equal(String(updated[key]),String(value),`${path}: exact decimal update ${key} mismatch`);
        else assert.deepEqual(updated[key],value,`${path}: update field ${key} not persisted in response`);
      }
      const refreshed=await expectOk(base,token,`${path}/${encodeURIComponent(id)}`);
      for(const [key,value] of Object.entries(update)) {
        if (['price','cost','taxRate','balance'].includes(key))
          assert.equal(String(refreshed[key]),String(value),`${path}: exact decimal refresh ${key} mismatch`);
        else assert.deepEqual(refreshed[key],value,`${path}: refresh lost field ${key}`);
      }
    }

    const list=await expectOk(base,token,`${path}?take=100`);
    assert.ok(Array.isArray(list),`${path}: list is not array`);
    assert.ok(list.some((row:any)=>String(row.id)===id),`${path}: created row missing after refresh/list`);
    const audit=await prisma.auditLog.findMany({where:{entityId:id},orderBy:{createdAt:'asc'}});
    assert.ok(audit.some(row=>row.action==='create'),`${path}: create audit missing`);
    if(update&&!immutable)assert.ok(audit.some(row=>row.action==='update'),`${path}: update audit missing`);

    if (nonDeletable) {
      await expectStatus(base,token,`${path}/${encodeURIComponent(id)}`,405,{method:'DELETE'});
      const retained=await expectOk(base,token,`${path}/${encodeURIComponent(id)}`);
      assert.equal(retained.id,id,`${path}: protected record was removed`);
    } else {
      await expectOk(base,token,`${path}/${encodeURIComponent(id)}`,{method:'DELETE'});
      await expectStatus(base,token,`${path}/${encodeURIComponent(id)}`,404);
      const deletedAudit=await prisma.auditLog.findMany({where:{entityId:id}});
      assert.ok(deletedAudit.some(row=>row.action==='delete'),`${path}: delete audit missing`);
    }
    return {id,auditCount:audit.length};
  } finally {
    if(id) {
      // This suite only runs against disposable CI PostgreSQL. Protected models
      // cannot be hard-deleted through the HTTP API as a fixture-cleanup shortcut.
      const delegateByPath:Record<string,any>={
        '/clients':prisma.client, '/suppliers':prisma.supplier,
        '/products':prisma.product, '/bank-accounts':prisma.bankAccount,
        '/tax-periods':prisma.taxPeriod
      };
      if(!nonDeletable)await delegateByPath[path]?.deleteMany({where:{id}}).catch(()=>undefined);
      await prisma.auditLog.deleteMany({where:{entityId:id}}).catch(()=>undefined);
    }
  }
}

test('post-merge real persistence: CRUD, audit, licensing and tenant isolation',async(t)=>{
  const tenant=await prisma.tenant.findUnique({where:{rif:QA_TENANT_RIF}});
  assert.ok(tenant,`QA tenant ${QA_TENANT_RIF} not found`);
  const admin=await prisma.userProfile.findFirst({where:{tenantId:tenant.id,email:ADMIN_EMAIL,status:'active'}});
  assert.ok(admin,`QA admin ${ADMIN_EMAIL} not found`);
  const platformPermission=await prisma.userRole.count({where:{userId:admin.id,role:{tenantId:tenant.id,permissions:{some:{permission:{key:'platform.manage'}}}}}});
  assert.ok(platformPermission>0,'Admin used by persistence E2E does not have platform.manage');
  // Production auth requires a live UserSession sid. Never bypass this in QA.
  const harness=await createRealBackendHarness();
  t.after(async()=>{await harness.close();});
  const token=harness.token;

  const qaUser=await prisma.userProfile.upsert({
    where:{tenantId_email:{tenantId:tenant.id,email:QA_USER_EMAIL}},
    update:{fullName:'QA Restricted User',status:'active'},
    create:{tenantId:tenant.id,email:QA_USER_EMAIL,fullName:'QA Restricted User',passwordHash:'qa-fixture-not-used-for-login',status:'active'}
  });
  t.after(async()=>{
    await prisma.userRole.deleteMany({where:{userId:qaUser.id}}).catch(()=>undefined);
    await prisma.userProfile.deleteMany({where:{id:qaUser.id,email:QA_USER_EMAIL}}).catch(()=>undefined);
  });
  const restrictedToken=await harness.issueSessionTokenFor(qaUser);

  const base=harness.base;

  await t.test('real DB health and auth middleware',async()=>{
    const health=await expectOk(base,token,'/health/db');
    assert.equal(health.database?.ready,true,'DB health must report a successful actual SQL probe');
    const restricted=await request(base,restrictedToken,'/clients');
    assert.equal(restricted.response.status,403,'Unlicensed QA role unexpectedly bypassed license guard');
  });

  await t.test('clientes CRUD persists across read/update/refresh/delete',async()=>{
    await assertCrud({base,token,path:'/clients',create:{rif:`J-${RUN}-C`,name:`${RUN} Cliente`,contact:'QA'},update:{name:`${RUN} Cliente Editado`,phone:'+580000000000'},identity:(row)=>row.rif===`J-${RUN}-C`});
  });

  await t.test('proveedores CRUD persists across read/update/refresh/delete',async()=>{
    await assertCrud({base,token,path:'/suppliers',create:{rif:`J-${RUN}-S`,name:`${RUN} Proveedor`,retentionProfile:'ordinary'},update:{name:`${RUN} Proveedor Editado`,contact:'QA Persistencia'},identity:(row)=>row.rif===`J-${RUN}-S`});
  });

  await t.test('productos CRUD persists and foreign tenant sentinel is invisible',async()=>{
    await assertCrud({base,token,path:'/products',create:{sku:`${RUN}-SKU`,name:`${RUN} Producto`,cost:7.25,price:11.5,minStock:1,taxRate:16},update:{name:`${RUN} Producto Editado`,price:12.75},identity:(row)=>row.sku===`${RUN}-SKU`});
    // The harness already validated the disposable database. Own this fixture
    // instead of assuming a historical seed row exists in every isolated run.
    const fixtureId=randomUUID();
    const foreignTenant=await prisma.tenant.create({data:{rif:'QA-XTENANT-'+fixtureId,name:'QA isolation fixture'}});
    try {
      const sentinel=await prisma.product.create({data:{tenantId:foreignTenant.id,sku:'QA-XTENANT-'+fixtureId,name:'QA Cross Tenant Sentinel'}});
      assert.notEqual(sentinel.tenantId,tenant.id,'Cross-tenant sentinel accidentally belongs to QA tenant');
      await expectStatus(base,token,`/products/${sentinel.id}`,404);
      await expectStatus(base,token,`/products/${sentinel.id}`,404,{method:'PUT',body:JSON.stringify({name:'ATTEMPTED CROSS TENANT UPDATE'})});
      await expectStatus(base,token,`/products/${sentinel.id}`,404,{method:'DELETE'});
      // Exercise product-only BOLA: no foreign client/supplier may short-circuit
      // before the nested product reference is actually checked.
      for(const [path,amountKey] of [['/sales','unitPrice'],['/purchases','unitCost']] as const){
        const number=`QA-XREF-${fixtureId}-${amountKey}`;
        const common={number,fiscalPeriod:'2099-09',status:'draft'};
        const foreign=await expectStatus(base,token,path,409,{
          method:'POST',body:JSON.stringify({...common,lines:[{productId:sentinel.id,
            description:'QA foreign product only',quantity:'1',taxRate:'0',[amountKey]:'10.00'}]})
        });
        assert.equal(foreign.payload?.error?.details?.code||foreign.payload?.details?.code,'CROSS_TENANT_REFERENCE');
        assert.ok(!JSON.stringify(foreign.payload).includes(sentinel.id),'Foreign product ID leaked');
        for(const invalid of [{productId:sentinel.id},'not-an-array',true]){
          await expectStatus(base,token,path,422,{method:'POST',body:JSON.stringify({...common,lines:invalid})});
        }
        const where={tenantId:tenant.id,number};
        const invoices=path==='/sales'?await prisma.salesInvoice.count({where}):await prisma.purchaseInvoice.count({where});
        assert.equal(invoices,0,'Rejected reference or malformed body created an invoice');
      }
      const unchanged=await prisma.product.findFirst({where:{id:sentinel.id,tenantId:foreignTenant.id}});
      assert.equal(unchanged?.name,'QA Cross Tenant Sentinel','Cross-tenant sentinel was modified');
    } finally {
      // Product insertion creates a legacy price entry/book through #856's
      // trigger. Remove only this isolated fixture's generated catalog, in
      // dependency order, without disabling FK or immutability guards.
      await prisma.$transaction(async(tx)=>{
        await tx.priceEntry.deleteMany({where:{tenantId:foreignTenant.id,targetType:'product'}});
        await tx.priceBook.deleteMany({where:{tenantId:foreignTenant.id,code:'LEGACY_PRODUCT',isSystem:true}});
        await tx.product.deleteMany({where:{tenantId:foreignTenant.id}});
        await tx.tenant.delete({where:{id:foreignTenant.id}});
      });
    }
  });

  await t.test('tenant RBAC replaces permission sets atomically and rejects platform grants',async()=>{
    const role=await prisma.role.create({data:{tenantId:tenant.id,name:'QA-RBAC-'+randomUUID(),system:false}});
    const path='/rbac/roles/'+encodeURIComponent(role.name)+'/permissions';
    const readKeys=async()=>(await prisma.rolePermission.findMany({
      where:{roleId:role.id,role:{tenantId:tenant.id}},include:{permission:true}
    })).map(row=>row.permission.key).sort();
    const replace=(permissionKeys:string[])=>({method:'PUT',body:JSON.stringify({permissionKeys})});
    try{
      await expectOk(base,token,path,replace(['dashboard.view','reports.view']));
      assert.deepEqual(await readKeys(),['dashboard.view','reports.view']);
      await expectStatus(base,token,path,403,replace(['dashboard.view','platform.manage']));
      assert.deepEqual(await readKeys(),['dashboard.view','reports.view'],'denied grant changed prior permissions');
      const expectedSets=[['clients.manage','dashboard.view'],['inventory.manage','reports.view']];
      await Promise.all(expectedSets.map(keys=>expectOk(base,token,path,replace(keys))));
      const final=await readKeys();
      assert.ok(expectedSets.some(keys=>JSON.stringify(keys)===JSON.stringify(final)),
        'concurrent replacement must commit one complete set, never merge both or leave an empty role');
    }finally{
      await prisma.rolePermission.deleteMany({where:{roleId:role.id}});
      await prisma.role.delete({where:{id:role.id,tenantId:tenant.id}});
    }
  });

  await t.test('cuentas bancarias CRUD persists across refresh',async()=>{
    await assertCrud({base,token,path:'/bank-accounts',create:{bankName:'Banco QA',accountNo:`${RUN}-0001`,currency:'USD'},update:{bankName:'Banco QA Editado'},nonDeletable:true,identity:(row)=>row.accountNo===`${RUN}-0001`});
  });

  await t.test('periodos fiscales CRUD persists across refresh',async()=>{
    const period=`2099-${String((Date.now()%9)+1).padStart(2,'0')}`;
    await assertCrud({base,token,path:'/tax-periods',create:{period},immutable:true,nonDeletable:true,identity:(row)=>row.period===period});
  });
});
