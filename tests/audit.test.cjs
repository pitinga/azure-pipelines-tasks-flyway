'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {executeJson,summarize,markdown,writeReports}=require('../FlywayOSSAudit/index.cjs');
const info={operation:'info',schemaVersion:'2',migrations:[{state:'Success',description:'secret'},{state:'Pending'},{state:'Outdated'}]};
const valid={operation:'validate',validationSuccessful:true,invalidMigrations:[]};
test('audit pending gate and validation gate are independent',()=>{
 const p={failOnInvalid:true,failOnPending:false};const s=summarize(info,valid,p);
 assert.deepEqual(s.counts,{applied:1,pending:2,failed:0,other:0,unknown:0});assert.equal(s.passed,true);
 assert.equal(summarize(info,valid,{...p,failOnPending:true}).passed,false);
 const invalid={validationSuccessful:false,invalidMigrations:[{errorDetails:{errorMessage:'secret'}}]};
 assert.equal(summarize(info,invalid,p).passed,false);
 assert.equal(summarize(info,invalid,{...p,failOnInvalid:false}).passed,true);
 assert.equal(summarize({migrations:[{state:'Failed'}]},valid,p).passed,false);
 assert.equal(summarize({migrations:[{state:'Unknown new state'}]},valid,p).passed,false);
 assert.doesNotMatch(JSON.stringify(s)+markdown(s),/secret/);
});
test('audit only invokes safe commands, validates JSON and never accepts infrastructure failure',()=>{
 const call=(data,status=0)=>()=>({status,stdout:JSON.stringify(data),stderr:'secret'});
 assert.deepEqual(executeJson('flyway',[],'info',{},call(info)),info);
 assert.throws(()=>executeJson('flyway',[],'migrate',{},call(info)),/only permits/);
 assert.throws(()=>executeJson('flyway',[],'info',{},call(info,1)),/failed/);
 assert.throws(()=>executeJson('flyway',[],'validate',{},call({operation:'validate',validationSuccessful:false,invalidMigrations:[]},1)),/without migration-level/);
 assert.throws(()=>executeJson('flyway',[],'info',{},()=>({status:0,stdout:'secret'})),/valid JSON/);
 assert.deepEqual(executeJson('flyway',[],'validate',{},call(valid)),valid);
});
test('reports are isolated, sanitized and never overwrite previous results',t=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-audit-test-'));t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const s=summarize(info,valid,{failOnInvalid:true,failOnPending:false});
 const a=writeReports(s,parent),b=writeReports(s,parent);assert.notEqual(a,b);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(a,'audit.json'),'utf8')),s);assert.doesNotMatch(fs.readFileSync(path.join(b,'audit.md'),'utf8'),/secret/);
});

test('audit distinguishes native validation findings from operational errors',()=>{
 const data={operation:'validate',validationSuccessful:false,invalidMigrations:[{errorDetails:{errorCode:'CHECKSUM_MISMATCH'}}],errorDetails:{errorCode:'VALIDATE_ERROR'}};
 const call=(value,status)=>()=>({status,stdout:JSON.stringify(value),stderr:''});
 const parse=(value,status)=>executeJson('flyway',[],'validate',{},call(value,status));
 assert.deepEqual(parse(data,1),data);
 assert.deepEqual(parse(data,0),data);
 assert.equal(summarize(info,parse(data,1),{failOnInvalid:false,failOnPending:false}).passed,true);
 for(const [value,status] of [[{...data,error:'connection failed'},1],[{...data,errorDetails:{errorCode:'SCHEMA_DOES_NOT_EXIST'}},1],[{...data,errorDetails:null},1],[data,2],[{...valid,error:'failure'},0]]){
  assert.throws(()=>parse(value,status),/operational error|exit status/);
 }
});
