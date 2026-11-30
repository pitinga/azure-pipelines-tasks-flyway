'use strict';
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises'),{performance}=require('node:perf_hooks');
async function withInstallLock(targetDir, action, settings = {}) {
  const timeoutMs = settings.timeoutMs ?? 15 * 60 * 1000;
  const pollMs = settings.pollMs ?? 500;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || !Number.isFinite(pollMs) || pollMs <= 0) {
    throw new Error('Invalid installation lock timeout or poll interval.');
  }
  const lock = targetDir + '.install-lock';
  await fsp.mkdir(path.dirname(targetDir), {recursive:true});
  const start = performance.now();
  let waiting = false;
  for (;;) {
    try {
      await fsp.mkdir(lock, {mode:0o700});
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const entry = await fsp.lstat(lock).catch(e => {if(e.code === 'ENOENT') return null; throw e;});
      if (!entry) continue;
      if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Invalid Flyway installation lock: ' + lock);
      if (!waiting) {
        console.log('Aguardando lock de instalação do Flyway: ' + lock);
        waiting = true;
      }
      const remaining = timeoutMs - (performance.now() - start);
      if (remaining <= 0) {
        throw new Error('Timeout aguardando lock de instalação: ' + lock +
          '. Verifique owner.json e remova o lock manualmente somente se nenhuma instalação estiver ativa.');
      }
      await delay(Math.min(pollMs, remaining));
    }
  }
  const owner = path.join(lock,'owner.json');
  try {
    await fsp.writeFile(owner, JSON.stringify({pid:process.pid,hostname:os.hostname(),startedAt:new Date().toISOString()})+'\n', {flag:'wx',mode:0o600});
    return await action();
  } finally {
    // Only the acquiring process reaches this cleanup. Do not remove recursively:
    // unexpected files indicate an invalid lock requiring operator inspection.
    try { await fsp.unlink(owner); } catch(e) { if(e.code !== 'ENOENT') throw e; }
    await fsp.rmdir(lock);
  }
}

const MARKER='.verified-installation.json';
async function sha256(file){
 const hash=crypto.createHash('sha256');
 for await(const chunk of fs.createReadStream(file))hash.update(chunk);
 return hash.digest('hex');
}
async function inventory(root){
 const base=await fsp.realpath(root),entries=[];
 async function walk(dir,rel=''){
  for(const name of (await fsp.readdir(dir)).sort()){
   const key=rel?rel+'/'+name:name;
   if(key===MARKER)continue;
   const file=path.join(dir,name),s=await fsp.lstat(file);
   if(s.isDirectory()){entries.push([key,'directory']);await walk(file,key);}
   else if(s.isFile()){
    if(s.nlink!==1)throw Error('Unexpected hard link in Flyway distribution: '+key);
    entries.push([key,'file',await sha256(file),process.platform==='win32'?0:s.mode&0o777]);
   }else if(s.isSymbolicLink()){
    const link=await fsp.readlink(file),resolved=await fsp.realpath(file),relative=path.relative(base,resolved);
    if(path.isAbsolute(link)||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Unsafe link in Flyway distribution: '+key);
    entries.push([key,'symlink',link]);
   }else throw Error('Unexpected entry in Flyway distribution: '+key);
  }
 }
 await walk(base);return entries;
}
async function writeMarker(root,archiveHash,verifiedBy){
 const manifest={schema:1,archiveHash,verifiedBy,files:await inventory(root)};
 await fsp.writeFile(path.join(root,MARKER),JSON.stringify(manifest)+'\n',{flag:'wx',mode:0o600});
}
async function validCache(root,binary,expected){
 try{
  if(!(await fsp.lstat(root)).isDirectory()||!(await fsp.lstat(binary)).isFile()||!(await fsp.lstat(path.join(root,MARKER))).isFile())return false;
  const m=JSON.parse(await fsp.readFile(path.join(root,MARKER),'utf8'));
  if(m.schema!==1||!/^[a-f0-9]{64}$/.test(m.archiveHash)||!Array.isArray(m.files)||!['explicit','official','unavailable'].includes(m.verifiedBy)||expected&&m.archiveHash!==expected.toLowerCase())return false;
  return JSON.stringify(await inventory(root))===JSON.stringify(m.files);
 }catch(e){if(['ENOENT','ENOTDIR'].includes(e.code)||e instanceof SyntaxError)return false;console.warn('Flyway cache integrity check failed: '+e.message);return false;}
}
module.exports={withInstallLock,sha256,inventory,writeMarker,validCache};
