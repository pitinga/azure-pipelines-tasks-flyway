'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {verifySha256,officialChecksum}=require('../FlywayOSSInstaller/index.cjs');
test('archive without trusted checksum is rejected before reading',async()=> {
 await assert.rejects(verifySha256('unused',''),/SHA-256 confiável obrigatório/);
});
test('missing or malformed official checksum is not treated as verified',async()=>{
 const url='https://github.com/flyway/flyway/releases/download/flyway-13.11.1/example.zip';
 const asset={name:'example.zip',browser_download_url:url};
 assert.equal(await officialChecksum('13.11.1',url,async()=>JSON.stringify({assets:[asset]})),null);
 await assert.rejects(officialChecksum('13.11.1',url,async()=>JSON.stringify({assets:[{...asset,digest:'invalid'}]})),/Invalid official/);
});

const {archivePath,validateTar}=require('../FlywayOSSInstaller/integrity.cjs');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{gzipSync}=require('node:zlib');
test('archive paths are confined to the expected distribution',()=>{
 assert.equal(archivePath('flyway-1.2.3/lib/a.jar','flyway-1.2.3'),'flyway-1.2.3/lib/a.jar');
 for(const s of ['../escape','/etc/passwd','flyway-1.2.3/../escape','flyway-1.2.3\\escape','other/a'])assert.throws(()=>archivePath(s,'flyway-1.2.3'),/Unsafe/);
});
function header(name,type='0',link=''){
 const h=Buffer.alloc(512);h.write(name);h.write('0000644',100);h.write('00000000000',124);h.fill(32,148,156);h.write(type,156);h.write(link,157);h.write('ustar',257);
 h.write(h.reduce((a,b)=>a+b,0).toString(8).padStart(6,'0')+'\0 ',148);return h;
}
test('TAR rejects traversal, hard links, symlink escapes and entries beneath symlinks',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'flyway-tar-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'test.tar.gz'),root='flyway-1.2.3';
 const write=async entries=>fs.writeFile(file,gzipSync(Buffer.concat([...entries,Buffer.alloc(1024)])));
 await write([header(root,'5'),header(root+'/flyway')]);await validateTar(file,root);
 for(const entries of [[header(root+'/../escape')],[header(root+'/a','1',root+'/b')],[header(root+'/a','2','../../escape')],[header(root+'/a','2','b'),header(root+'/a/file'),header(root+'/b','5')]]){await write(entries);await assert.rejects(validateTar(file,root));}
});

test('ZIP preflight blocks traversal before extraction on Windows',{skip:process.platform!=='win32'},async t=>{
 const {spawnSync}=require('node:child_process'),{extract}=require('../FlywayOSSInstaller/index.cjs');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'flyway-zip-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'bad.zip'),dest=path.join(root,'dest');await fs.mkdir(dest);
 const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const script="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression; Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::Open('"+file.replace(/'/g,"''")+"',[System.IO.Compression.ZipArchiveMode]::Create); $null=$zip.CreateEntry('flyway-1.2.3/../escape'); $zip.Dispose()";
 const run=spawnSync(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 await assert.rejects(extract(file,dest,'flyway-1.2.3'));
 assert.deepEqual(await fs.readdir(dest),[]);
});
