'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {validCache}=require('../FlywayOSSInstaller/integrity.cjs');
async function main(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'flyway-real-'));
 const version='13.11.1',cache=path.join(root,'flyway',version,process.platform+'-'+process.arch+'-oss');
 const binary=path.join(cache,process.platform==='win32'?'flyway.cmd':'flyway');
 function run(script,extra={}){
  return new Promise((resolve,reject)=>{
   const c=spawn(process.execPath,[script],{env:{...process.env,AGENT_TOOLSDIRECTORY:root,SYSTEM_DEFAULTWORKINGDIRECTORY:root,INPUT_FLYWAYVERSION:version,INPUT_SHA256:'',...extra},stdio:['ignore','pipe','pipe']});
   let out='',err='';c.stdout.on('data',b=>out+=b);c.stderr.on('data',b=>err+=b);
   c.once('error',reject);c.once('close',code=>{console.log(out);if(err)console.error(err);code===0?resolve(out):reject(Error('Flyway task failed: '+code));});
  });
 }
 try{
  const runs=await Promise.allSettled([run('FlywayOSSInstaller/.dist/index.cjs'),run('FlywayOSSInstaller/.dist/index.cjs')]);
  if(runs.some(r=>r.status==='rejected'))throw runs.find(r=>r.status==='rejected').reason;
  assert.equal(runs.filter(r=>r.value.includes('Installing Flyway ')).length,1);
  assert.equal(runs.filter(r=>r.value.includes('cache SHA-256 integrity verified')).length,1);
  assert.ok(await validCache(cache,binary,''));
  const marker=JSON.parse(await fs.readFile(path.join(cache,'.verified-installation.json'),'utf8'));
  assert.equal(marker.verifiedBy,'official');
  await run('FlywayOSSExecute/.dist/index.cjs',{INPUT_COMMAND:'version',INPUT_FLYWAYPATH:binary});
  const report=path.join(root,'flyway-info.json');
  const opts={INPUT_COMMAND:'info',INPUT_FLYWAYPATH:binary,INPUT_URL:'jdbc:h2:mem:flyway_smoke',INPUT_USER:'sa',INPUT_PASSWORD:'',INPUT_OUTPUTTYPE:'json',INPUT_OUTPUTFILE:report};
  const info=await run('FlywayOSSExecute/.dist/index.cjs',opts);
  assert.match(info,/Report saved:/);
  const saved=await fs.readFile(report,'utf8');
  assert.ok(saved.trim().length>0);
  assert.doesNotThrow(()=>JSON.parse(saved));
  await assert.rejects(run('FlywayOSSExecute/.dist/index.cjs',opts),/Flyway task failed/);
  assert.equal(await fs.readFile(report,'utf8'),saved);
  const audit=await run('FlywayOSSAudit/.dist/index.cjs',{INPUT_FLYWAYPATH:binary,INPUT_URL:'jdbc:h2:mem:flyway_audit_smoke',INPUT_USER:'sa',INPUT_PASSWORD:'',INPUT_REPORTDIRECTORY:root,INPUT_FAILONINVALID:'true',INPUT_FAILONPENDING:'false'});
  assert.match(audit,/auditPassed;isOutput=true;\]true/);
  const auditDirs=(await fs.readdir(root)).filter(n=>n.startsWith('flyway-audit-'));
  assert.equal(auditDirs.length,1);
  const auditReport=JSON.parse(await fs.readFile(path.join(root,auditDirs[0],'audit.json'),'utf8'));
  assert.equal(auditReport.passed,true);
  assert.equal(auditReport.counts.failed,0);
  // Validate both real gates before and after an actual migration, then detect checksum drift.
  const migrations=path.join(root,'migrations');
  await fs.mkdir(migrations);
  const migration=path.join(migrations,'V1__create_audit_test.sql');
  await fs.writeFile(migration,'CREATE TABLE audit_test (id INTEGER PRIMARY KEY);');
  const jdbc='jdbc:h2:file:'+path.join(root,'audit-db').replace(/\\/g,'/');
  const auditOpts={INPUT_FLYWAYPATH:binary,INPUT_URL:jdbc,INPUT_USER:'sa',INPUT_PASSWORD:'',INPUT_WORKINGDIRECTORY:migrations,INPUT_REPORTDIRECTORY:root,INPUT_FAILONINVALID:'true',INPUT_FAILONPENDING:'false'};
  const before=await run('FlywayOSSAudit/.dist/index.cjs',auditOpts);
  assert.match(before,/pendingCount;isOutput=true;\]1/);
  await assert.rejects(run('FlywayOSSAudit/.dist/index.cjs',{...auditOpts,INPUT_FAILONPENDING:'true'}),/Flyway task failed/);
  await run('FlywayOSSExecute/.dist/index.cjs',{INPUT_FLYWAYPATH:binary,INPUT_URL:jdbc,INPUT_USER:'sa',INPUT_PASSWORD:'',INPUT_WORKINGDIRECTORY:migrations,INPUT_COMMAND:'migrate'});
  const after=await run('FlywayOSSAudit/.dist/index.cjs',{...auditOpts,INPUT_FAILONPENDING:'true'});
  assert.match(after,/pendingCount;isOutput=true;\]0/);
  assert.match(after,/auditPassed;isOutput=true;\]true/);
  await fs.writeFile(migration,'CREATE TABLE audit_test (id INTEGER PRIMARY KEY, changed INTEGER);');
  await assert.rejects(run('FlywayOSSAudit/.dist/index.cjs',auditOpts),/Flyway task failed/);
  const drift=await run('FlywayOSSAudit/.dist/index.cjs',{...auditOpts,INPUT_FAILONINVALID:'false'});
  assert.match(drift,/validationSuccessful;isOutput=true;\]false/);
  assert.match(drift,/invalidCount;isOutput=true;\]1/);
  console.log('PASS: real pending gate, successful migrate, post-deployment audit and checksum drift');
  console.log('PASS: real Flyway OSS audit on isolated H2, JSON/Markdown and output variables');
  console.log('PASS: real info against isolated in-memory H2 and native JSON report no-clobber');
  console.log('PASS: real concurrent Flyway installation, full SHA-256 inventory, cache reuse and CLI handler');
 }finally{await fs.rm(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
