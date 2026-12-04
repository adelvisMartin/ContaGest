import { Router, type Response } from 'express';
import { canonicalPageInteger } from '../../shared/http-query-pagination.mjs';
import { z } from 'zod';
import { prisma } from '../../database/prisma.js';
import { asyncHandler, HttpError, ok } from '../../shared/http.js';
import { requireTenant, requirePermission } from '../../shared/middleware/context.js';
import { validateBody } from '../../shared/middleware/validate.js';
import { projectPublicServiceCatalog } from './service-public-projection.mjs';
import {
  createServiceCategory,setServiceCategoryStatus,createCatalogService,replaceServiceSteps,
  assignServiceStaff,assignServiceLocation,setServiceStatus
} from './service-catalog.service.js';

const router=Router();
router.use(requireTenant);
// Until public tenant resolution is implemented, all routes (including the
// "public projection") require a session with admin permission. No anonymous
// request can set tenantId or view another tenant's private catalog.
router.use(requirePermission('admin.manage'));
const ctx=(req:any)=>req.context as {tenantId:string;userId?:string;ip?:string;userAgent?:string};
const uuid=z.string().uuid();
const category=z.object({
  slug:z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  name:z.string().trim().min(1).max(160),
  displayOrder:z.number().int().min(-10000).max(10000).default(0)
}).strict();
const categoryStatus=z.object({
  status:z.enum(['active','archived'])
}).strict();
const service=z.object({
  name:z.string().trim().min(1).max(160),
  description:z.string().max(600).nullish(),
  categoryId:uuid.nullish(),productId:uuid.nullish(),
  modality:z.enum(['onsite','remote','hybrid']).default('onsite'),
  durationMinutes:z.number().int().min(1).max(2880)
}).strict();
const step=z.object({
  id:uuid.optional(),position:z.number().int().min(1).max(24),
  label:z.string().trim().min(1).max(120),
  durationMinutes:z.number().int().min(1).max(480),
  gapAfterMinutes:z.number().int().min(0).max(180).default(0)
}).strict();
const steps=z.object({expectedVersion:z.number().int().min(1),
  steps:z.array(step).min(1).max(24)}).strict();
const status=z.object({
  expectedVersion:z.number().int().min(1),
  status:z.enum(['active','archived']),
  visibility:z.enum(['internal','public']).default('internal')
}).strict();
const listQuery=z.object({
  take:z.preprocess(canonicalPageInteger,z.number().int().min(1).max(100).default(50)),
  skip:z.preprocess(canonicalPageInteger,z.number().int().min(0).max(100000).default(0))
}).strict();
// Keep legacy default page sizes while allowing bounded, tenant-scoped filters.
const categoryListQuery=z.object({
  take:z.preprocess(canonicalPageInteger,z.number().int().min(1).max(100).default(100)),
  skip:z.preprocess(canonicalPageInteger,z.number().int().min(0).max(100000).default(0)),
  status:z.enum(['active','archived']).optional(),
  search:z.string().trim().min(1).max(80).optional()
}).strict();
const serviceListQuery=listQuery.extend({
  status:z.enum(['draft','active','archived']).optional(),
  categoryId:uuid.optional(),
  search:z.string().trim().min(1).max(80).optional()
}).strict();
function setPageHeaders(res:Response,count:number,take:number,skip:number){
  const hasMore=count>take;
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Pagination-Has-More',hasMore?'true':'false');
  if(hasMore)res.setHeader('X-Pagination-Next-Skip',String(skip+take));
}
function params(req:any){
  const parsed=uuid.safeParse(req.params.id);
  if(!parsed.success)throw new HttpError(422,'Identificador de servicio inválido.');
  return parsed.data;
}
function assignment(req:any,key:'employeeId'|'locationId'){
  const parsed=uuid.safeParse(req.params[key]);
  if(!parsed.success)throw new HttpError(422,'Identificador de referencia inválido.');
  return parsed.data;
}

router.get('/categories',asyncHandler(async(req,res)=>{
  const tenantId=ctx(req).tenantId;
  const {take,skip,status,search}=categoryListQuery.parse(req.query);
  const rows=await prisma.serviceCatalogCategory.findMany({
    where:{tenantId,...(status?{status}:{}),
      ...(search?{name:{contains:search,mode:'insensitive' as const}}:{})},
    orderBy:[{displayOrder:'asc'},{name:'asc'},{id:'asc'}],take:take+1,skip
  });
  setPageHeaders(res,rows.length,take,skip);
  ok(res,rows.slice(0,take));
}));
router.post('/categories',validateBody(category),asyncHandler(async(req,res)=>{
  ok(res,await createServiceCategory(ctx(req),req.body),201);
}));
router.patch('/categories/:id/status',validateBody(categoryStatus),asyncHandler(async(req,res)=>{
  const id=uuid.safeParse(req.params.id);
  if(!id.success)throw new HttpError(422,'Identificador de categoría inválido.');
  ok(res,await setServiceCategoryStatus(ctx(req),id.data,req.body.status));
}));
router.get('/public',asyncHandler(async(req,res)=>{
  const pagination=listQuery.parse(req.query);
  const tenantId=ctx(req).tenantId;
  const rows=await prisma.serviceDefinition.findMany({
    // Product and location lifecycles can change independently after publication.
    // Filter in SQL before pagination: no stale public offers or misleading page headers.
    where:{tenantId,status:'active',visibility:'public',
      product:{is:{tenantId,active:true}},
      OR:[
        {modality:'remote'},
        {locations:{some:{tenantId,location:{is:{tenantId,status:'active'}}}}}
      ]},
    select:{id:true,tenantId:true,categoryId:true,name:true,description:true,status:true,
      visibility:true,version:true,modality:true,durationMinutes:true},
    orderBy:[{name:'asc'},{id:'asc'}],take:pagination.take+1,skip:pagination.skip
  });
  setPageHeaders(res,rows.length,pagination.take,pagination.skip);
  ok(res,projectPublicServiceCatalog({tenantId,rows:rows.slice(0,pagination.take)}));
}));
router.get('/services',asyncHandler(async(req,res)=>{
  const {take,skip,status,categoryId,search}=serviceListQuery.parse(req.query);
  const rows=await prisma.serviceDefinition.findMany({
    where:{tenantId:ctx(req).tenantId,...(status?{status}:{}),
      ...(categoryId?{categoryId}:{}),
      ...(search?{name:{contains:search,mode:'insensitive' as const}}:{})},
    orderBy:[{name:'asc'},{id:'asc'}],take:take+1,skip
  });
  setPageHeaders(res,rows.length,take,skip);
  ok(res,rows.slice(0,take));
}));
router.post('/services',validateBody(service),asyncHandler(async(req,res)=>{
  ok(res,await createCatalogService(ctx(req),req.body),201);
}));
router.get('/services/:id',asyncHandler(async(req,res)=>{
  const tenantId=ctx(req).tenantId,id=params(req);
  const found=await prisma.serviceDefinition.findFirst({
    where:{tenantId,id},include:{
      steps:{orderBy:{position:'asc'}},
      staff:{select:{employeeId:true}},locations:{select:{locationId:true}},
      revisions:{orderBy:{version:'desc'},take:1}
    }
  });
  if(!found)throw new HttpError(404,'Servicio no encontrado.');
  ok(res,found);
}));
router.put('/services/:id/steps',validateBody(steps),asyncHandler(async(req,res)=>{
  ok(res,await replaceServiceSteps(ctx(req),params(req),req.body.expectedVersion,req.body.steps));
}));
router.patch('/services/:id/status',validateBody(status),asyncHandler(async(req,res)=>{
  ok(res,await setServiceStatus(ctx(req),params(req),
    req.body.expectedVersion,req.body.status,req.body.visibility));
}));
router.put('/services/:id/staff/:employeeId',asyncHandler(async(req,res)=>{
  ok(res,await assignServiceStaff(ctx(req),params(req),assignment(req,'employeeId'),true));
}));
router.delete('/services/:id/staff/:employeeId',asyncHandler(async(req,res)=>{
  ok(res,await assignServiceStaff(ctx(req),params(req),assignment(req,'employeeId'),false));
}));
router.put('/services/:id/locations/:locationId',asyncHandler(async(req,res)=>{
  ok(res,await assignServiceLocation(ctx(req),params(req),assignment(req,'locationId'),true));
}));
router.delete('/services/:id/locations/:locationId',asyncHandler(async(req,res)=>{
  ok(res,await assignServiceLocation(ctx(req),params(req),assignment(req,'locationId'),false));
}));
// The staff-side and service-side read from the same relational assignment.
router.get('/staff/:employeeId/services',asyncHandler(async(req,res)=>{
  const tenantId=ctx(req).tenantId,employeeId=assignment(req,'employeeId');
  const staff=await prisma.employee.findFirst({where:{tenantId,id:employeeId},
    select:{id:true}});
  if(!staff)throw new HttpError(404,'Profesional no encontrado.');
  ok(res,await prisma.serviceStaffCapability.findMany({
    where:{tenantId,employeeId},select:{serviceId:true},orderBy:{serviceId:'asc'}
  }));
}));

export default router;
