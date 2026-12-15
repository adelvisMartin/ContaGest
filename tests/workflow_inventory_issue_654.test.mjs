import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {auditWorkflowInventory} from '../scripts/workflow-inventory-v654.mjs';

test('the live workflow catalog classifies every deployed CI and manual gate',()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const report=auditWorkflowInventory(root);
 assert.equal(report.ok,true,report.errors.join('\n'));
 assert.equal(report.classifiedCount,report.workflowCount);
});

function fixture(fn) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cg654-'));
 const workflows=path.join(dir,'.github/workflows');
 fs.mkdirSync(workflows,{recursive:true});
 const file='.github/workflows/sample.yml';
 const yaml=['name: Sample Gate','on:','  pull_request:','    branches: [main]','  workflow_dispatch:','permissions:','  contents: read','jobs:','  unit:','    name: Unit Gate','    runs-on: ubuntu-latest','    steps:','      - run: node --test',''].join('\n');
 fs.writeFileSync(path.join(dir,file),yaml);
 const manifest={schemaVersion:1,issue:654,workflows:[{file,classification:'AUTHORITATIVE',owner:'qa',status:'ACTIVE',reason:'Maintained sample gate'}]};
 try{return fn({dir,file,manifest,workflows});}finally{fs.rmSync(dir,{force:true,recursive:true});}
}

test('a classified workflow yields an auditable trigger and job manifest',()=>fixture(({dir,manifest})=>{
 const r=auditWorkflowInventory(dir,manifest);
 assert.equal(r.ok,true,JSON.stringify(r.errors));
 assert.equal(r.workflowCount,1);
 assert.deepEqual(r.workflows[0].triggers,['pull_request','workflow_dispatch']);
 assert.deepEqual(r.workflows[0].jobs,['unit']);
}));
test('new workflows require an explicit owner and status',()=>fixture(({dir,workflows,manifest})=>{
 fs.writeFileSync(path.join(workflows,'new.yml'),'name: New\non:\n  push:\njobs:\n  check:\n    runs-on: ubuntu-latest\n');
 assert.match(auditWorkflowInventory(dir,manifest).errors.join(' '),/UNCLASSIFIED_WORKFLOW/);
}));
test('duplicate entries are rejected rather than overwritten',()=>fixture(({dir,manifest})=>{
 manifest.workflows.push({...manifest.workflows[0]});
 assert.match(auditWorkflowInventory(dir,manifest).errors.join(' '),/DUPLICATE_INVENTORY_ENTRY/);
}));
test('invalid paths, owner, status and classification cannot bypass review',()=>fixture(({dir,manifest})=>{
 manifest.workflows[0]={...manifest.workflows[0],file:'../escape.yml',owner:'',classification:'UNCLASSIFIED',status:'DONE'};
 const out=auditWorkflowInventory(dir,manifest).errors.join(' ');
 for (const token of ['INVALID_INVENTORY_PATH','UNCLASSIFIED_WORKFLOW']) assert.match(out,new RegExp(token));
}));
test('no job or trigger fails closed',()=>fixture(({dir,file,manifest})=>{
 fs.writeFileSync(path.join(dir,file),'name: Broken\njobs:\n');
 const r=auditWorkflowInventory(dir,manifest);
 assert.equal(r.ok,false);
 assert.match(r.errors.join(' '),/WORKFLOW_TRIGGERS_UNDETECTED/);
 assert.match(r.errors.join(' '),/WORKFLOW_JOBS_UNDETECTED/);
}));
test('temporary workflows remain review-required, not silently removed',()=>fixture(({dir,manifest})=>{
 manifest.workflows[0]={...manifest.workflows[0],classification:'TEMPORARY',status:'REVIEW_REQUIRED'};
 const r=auditWorkflowInventory(dir,manifest);
 assert.equal(r.ok,true);
 assert.match(r.warnings.join(' '),/REVIEW_TEMPORARY/);
}));
test('retired temporary workflow without consumer proof is rejected',()=>fixture(({dir,manifest})=>{
 manifest.workflows[0]={...manifest.workflows[0],classification:'TEMPORARY',status:'RETIRED'};
 assert.match(auditWorkflowInventory(dir,manifest).errors.join(' '),/RETIREMENT_WITHOUT_CONSUMER_PROOF/);
}));

test('historical typecheck repair retains its check but verifies without writes',()=>{
 const workflow=fs.readFileSync(new URL('../.github/workflows/temp-typecheck-repair.yml',import.meta.url),'utf8');
 assert.match(workflow,/^name: TEMP Typecheck Repair$/m);
 assert.match(workflow,/^  repair:$/m);
 assert.match(workflow,/github\.head_ref == 'fix\/toolchain-lock-v26-finalize'/);
 assert.match(workflow,/^permissions:\n  contents: read$/m);
 assert.doesNotMatch(workflow,/\b(?:contents|actions|pull-requests):\s*write\b|\bgit (?:add|commit|push)\b|\bwriteFileSync\b|\bp\.write_text\b/);
 assert.match(workflow,/ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
 assert.match(workflow,/persist-credentials: false/);
 assert.match(workflow,/test "\$\(git rev-parse HEAD\)" = "\$CANDIDATE_SHA"/);
 const match=workflow.match(/node --input-type=module <<'NODE'\n([\s\S]*?)\n          NODE(?:\n|$)/);
 assert.ok(match,'read-only verifier must be executable');
 const script=match[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cg1410-repair-'));
 const file=path.join(dir,'backend/src/modules/imports/imports.routes.ts');
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const repaired=[
  "    if(type==='accounts'){",
  '      const account=normalized as z.infer<typeof accountRow>;',
  "      if(account.parentCode&&!dbAccountCodes.has(account.parentCode)&&!plannedAccountCodes.has(account.parentCode))errors.push(issue('parentCode','IMPORT_PARENT_NOT_FOUND',`La cuenta padre ${account.parentCode} no existe ni está incluida en el batch.`));",
  '    }'
 ].join('\n');
 const old="    if(type==='accounts'&&normalized.parentCode&&!dbAccountCodes.has(normalized.parentCode)&&!plannedAccountCodes.has(normalized.parentCode))errors.push(issue('parentCode','IMPORT_PARENT_NOT_FOUND',`La cuenta padre ${normalized.parentCode} no existe ni está incluida en el batch.`));";
 try {
  for(const [source,pass] of [[repaired,true],[repaired.replaceAll('\n','\r\n'),true],[old,false],['unrelated source',false],[repaired+'\n'+old,false],[repaired+'\n'+repaired,false]]) {
   fs.writeFileSync(file,source);
   const result=spawnSync(process.execPath,['--input-type=module','-'],{cwd:dir,input:script,encoding:'utf8',timeout:5000});
   assert.ifError(result.error);
   assert.equal(result.status,pass?0:1,result.stderr);
   if(!pass)assert.match(result.stderr,/TYPECHECK_REPAIR_NOT_PRESENT/);
   assert.equal(fs.readFileSync(file,'utf8'),source,'verification must not change the source');
  }
  fs.unlinkSync(file);
  const missing=spawnSync(process.execPath,['--input-type=module','-'],{cwd:dir,input:script,encoding:'utf8',timeout:5000});
  assert.ifError(missing.error);
  assert.equal(missing.status,1);
  assert.match(missing.stderr,/ENOENT/);
  assert.equal(fs.existsSync(file),false);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
