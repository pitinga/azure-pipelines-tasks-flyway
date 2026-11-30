'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {validCache}=require('../FlywayInstaller/integrity.cjs');
async function main(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'flyway-real-'));
 const version='13.11.1',cache=path.join(root,'flyway',version,process.platform+'-'+process.arch+'-community');
 const binary=path.join(cache,process.platform==='win32'?'flyway.cmd':'flyway');
 function run(script,extra={}){
  return new Promise((resolve,reject)=>{
   const c=spawn(process.execPath,[script],{env:{...process.env,AGENT_TOOLSDIRECTORY:root,SYSTEM_DEFAULTWORKINGDIRECTORY:root,INPUT_FLYWAYVERSION:version,INPUT_EDITION:'community',...extra},stdio:['ignore','pipe','pipe']});
   let out='',err='';c.stdout.on('data',b=>out+=b);c.stderr.on('data',b=>err+=b);
   c.once('error',reject);c.once('close',code=>{console.log(out);if(err)console.error(err);code===0?resolve(out):reject(Error('Flyway task failed: '+code));});
  });
 }
 try{
  const runs=await Promise.allSettled([run('FlywayInstaller/.dist/index.cjs'),run('FlywayInstaller/.dist/index.cjs')]);
  if(runs.some(r=>r.status==='rejected'))throw runs.find(r=>r.status==='rejected').reason;
  assert.equal(runs.filter(r=>r.value.includes('Installing Flyway ')).length,1);
  assert.equal(runs.filter(r=>r.value.includes('cache SHA-256 integrity verified')).length,1);
  assert.ok(await validCache(cache,binary,''));
  const marker=JSON.parse(await fs.readFile(path.join(cache,'.verified-installation.json'),'utf8'));
  assert.equal(marker.verifiedBy,'official');
  await run('FlywayCLI/.dist/index.cjs',{INPUT_COMMAND:'version',INPUT_FLYWAYPATH:binary});
  console.log('PASS: real concurrent Flyway installation, full SHA-256 inventory, cache reuse and CLI handler');
 }finally{await fs.rm(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
