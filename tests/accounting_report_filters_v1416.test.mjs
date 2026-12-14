import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeAccountingReportFilters,appliedAccountingReportFilters} from '../frontend/src/services/accountingReportFilters.js';

test('accounting reports accept only valid inclusive date ranges',()=>{
  assert.deepEqual(normalizeAccountingReportFilters({from:'2024-02-29',to:'2024-03-01',account:'Caja'}),{from:'2024-02-29',to:'2024-03-01',account:'Caja'});
  for(const input of [{from:'2026-02-29'},{to:'2026-13-01'},{from:'2026-12-02',to:'2026-12-01'},{from:'invalid'},{from:123}]) assert.throws(()=>normalizeAccountingReportFilters(input));
  assert.deepEqual(normalizeAccountingReportFilters(),{from:'',to:'',account:''});
});
test('applied filters are independent for each report and safe on malformed persisted state',()=>{
  const state={accountingReportFilters:{generalLedger:{from:'2026-01-01',account:'Caja'},trialBalance:{to:'2026-03-01'}}};
  assert.equal(appliedAccountingReportFilters(state,'generalLedger').account,'Caja');
  assert.equal(appliedAccountingReportFilters(state,'trialBalance').account,'');
  assert.equal(appliedAccountingReportFilters(state,'trialBalance').to,'2026-03-01');
  assert.equal(appliedAccountingReportFilters({accountingReportFilters:{trialBalance:{from:'bad'}}},'trialBalance').from,'');
});
test('active routes use applied filters for screen, export and print, with labeled canonical fields',()=>{
  for(const [page,key,prefix] of [['GeneralLedgerPage','generalLedger','gl'],['TrialBalancePage','trialBalance','tb']]){
    const source=readFileSync(new URL('../frontend/src/pages/'+page+'.js',import.meta.url),'utf8');
    assert.ok(source.includes("appliedAccountingReportFilters(state, '"+key+"')"));
    assert.ok(source.includes("appliedAccountingReportFilters(Store.get(), '"+key+"')"));
    assert.ok(source.includes("id:'"+prefix+"From',type:'date',value:filters.from"));
    assert.ok(source.includes("id:'"+prefix+"To',type:'date',value:filters.to"));
    assert.match(source,/normalizeAccountingReportFilters\(inputFilters\(\)\)/);
  }
});
