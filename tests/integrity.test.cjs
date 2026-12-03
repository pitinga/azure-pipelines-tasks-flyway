'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {writeMarker,validCache,withInstallLock}=require('../FlywayOSSInstaller/integrity.cjs');
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'flyway-integrity-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}
test('full distribution integrity and explicit archive pin survive cache reuse; jar change invalidates',async t=>{
 const root=await fixture(t),binary=path.join(root,'flyway'),jar=path.join(root,'lib.jar');
 await fs.writeFile(binary,'launcher',{mode:0o755});await fs.writeFile(jar,'jar');
 assert.equal(await validCache(root,binary,''),false);
 await writeMarker(root,'a'.repeat(64),'official');
 assert.equal(await validCache(root,binary,'a'.repeat(64)),true);
 assert.equal(await validCache(root,binary,'b'.repeat(64)),false);
 await fs.writeFile(jar,'modified');assert.equal(await validCache(root,binary,''),false);
});
test('four independent installer processes serialize and reuse one installation',async t=>{
 const root=await fixture(t),target=path.join(root,'version');
 const worker="const fs=require('node:fs/promises');require(process.argv[1]).withInstallLock(process.argv[2],async()=>{const p=process.argv[2]+'.trace';try{await fs.access(p)}catch(e){if(e.code!=='ENOENT')throw e;await new Promise(r=>setTimeout(r,150));await fs.writeFile(p,'installed\\\\n')}await fs.appendFile(p,'used\\\\n')},{timeoutMs:10000,pollMs:20}).catch(e=>{console.error(e);process.exitCode=1})";
 const children=Array.from({length:4},()=>spawn(process.execPath,['-e',worker,require.resolve('../FlywayOSSInstaller/integrity.cjs'),target],{stdio:'ignore'}));
 for(const [code] of await Promise.all(children.map(c=>once(c,'exit'))))assert.equal(code,0);
 const trace=await fs.readFile(target+'.trace','utf8');
 assert.equal((trace.match(/installed/g)||[]).length,1);assert.equal((trace.match(/used/g)||[]).length,4);
});
test('lock releases after error; timeout never steals a lock',async t=>{
 const root=await fixture(t),target=path.join(root,'version');
 await assert.rejects(withInstallLock(target,async()=>{throw Error('failure')}),/failure/);
 await fs.mkdir(target+'.install-lock');
 await assert.rejects(withInstallLock(target,()=>assert.fail(),{timeoutMs:50,pollMs:10}),/Timed out/);
 assert.ok((await fs.stat(target+'.install-lock')).isDirectory());
});

test('unverified legacy cache and hard-linked marker are rejected',async t=>{
 const root=await fixture(t),binary=path.join(root,'flyway'),marker=path.join(root,'.verified-installation.json');
 await fs.writeFile(binary,'launcher',{mode:0o755});
 await assert.rejects(writeMarker(root,'a'.repeat(64),'unavailable'),/Verified archive/);
 await writeMarker(root,'a'.repeat(64),'official');
 const m=JSON.parse(await fs.readFile(marker,'utf8'));m.verifiedBy='unavailable';
 await fs.writeFile(marker,JSON.stringify(m));assert.equal(await validCache(root,binary,''),false);
 m.verifiedBy='official';await fs.writeFile(marker,JSON.stringify(m));await fs.link(marker,marker+'.link');
 assert.equal(await validCache(root,binary,''),false);
});
test('independent locks and invalid lock path',async t=>{
 const root=await fixture(t),a=path.join(root,'a'),b=path.join(root,'b');
 await withInstallLock(a,()=>withInstallLock(b,async()=>{}, {timeoutMs:100}));
 await fs.writeFile(a+'.install-lock','invalid');
 await assert.rejects(withInstallLock(a,()=>assert.fail()),/Invalid Flyway installation lock/);
 assert.equal(await fs.readFile(a+'.install-lock','utf8'),'invalid');
});
