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
 if(!['explicit','official'].includes(verifiedBy)||!/^[a-f0-9]{64}$/.test(archiveHash))throw Error('Verified archive SHA-256 required');
 const manifest={schema:1,archiveHash,verifiedBy,files:await inventory(root)};
 await fsp.writeFile(path.join(root,MARKER),JSON.stringify(manifest)+'\n',{flag:'wx',mode:0o600});
}
async function validCache(root,binary,expected){
 try{
  if(!(await fsp.lstat(root)).isDirectory()||!(await fsp.lstat(binary)).isFile()||!(await fsp.lstat(path.join(root,MARKER))).isFile())return false;
  const bin=await fsp.lstat(binary), marker=await fsp.lstat(path.join(root,MARKER));
  if(bin.nlink!==1||marker.nlink!==1||(process.platform!=='win32'&&(bin.mode&0o111)===0))return false;
  const m=JSON.parse(await fsp.readFile(path.join(root,MARKER),'utf8'));
  if(m.schema!==1||!/^[a-f0-9]{64}$/.test(m.archiveHash)||!Array.isArray(m.files)||!['explicit','official'].includes(m.verifiedBy)||expected&&m.archiveHash!==expected.toLowerCase())return false;
  return JSON.stringify(await inventory(root))===JSON.stringify(m.files);
 }catch(e){if(['ENOENT','ENOTDIR'].includes(e.code)||e instanceof SyntaxError)return false;console.warn('Flyway cache integrity check failed: '+e.message);return false;}
}
module.exports={withInstallLock,sha256,inventory,writeMarker,validCache};

function archivePath(name,root){
 const normalized=name.replace(/\/$/,'');
 if(!normalized||normalized.includes('\\')||/[\x00-\x1f\x7f:]/.test(normalized)||normalized.split('/').some(x=>!x||x==='.'||x==='..')||!(normalized===root||normalized.startsWith(root+'/')))throw Error('Unsafe archive path: '+name);
 return normalized;
}
function tarNumber(b){
 if(b[0]&128)throw Error('Unsupported TAR numeric encoding');
 const s=b.toString('ascii').replace(/\0.*$/,'').trim();
 if(!/^[0-7]*$/.test(s))throw Error('Invalid TAR number');
 const n=parseInt(s||'0',8);
 if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid TAR size');return n;
}
async function validateTar(filename,root){
 const input=fs.createReadStream(filename),stream=input.pipe(require('node:zlib').createGunzip());
 const entries=new Map();let pending=Buffer.alloc(0),skip=0,total=0,zeros=0,payload=null,meta={},seen=0;
 const str=b=>b.toString('utf8').split('\0')[0];
 const parsePax=b=>{
  const out={};let pos=0;
  while(pos<b.length){const space=b.indexOf(32,pos);if(space<0)throw Error('Invalid PAX');const len=Number(b.subarray(pos,space).toString('ascii'));if(!Number.isSafeInteger(len)||len<=space-pos+2||pos+len>b.length||b[pos+len-1]!==10)throw Error('Invalid PAX');
   const line=b.subarray(space+1,pos+len-1).toString('utf8'),eq=line.indexOf('=');if(eq<1)throw Error('Invalid PAX');
   const key=line.slice(0,eq);if(!['path','linkpath','mtime','atime','ctime','uid','gid','uname','gname','comment','charset'].includes(key))throw Error('Unsupported PAX property: '+key);out[key]=line.slice(eq+1);pos+=len;
  }return out;
 };
 try{
 for await(const chunk of stream){
  pending=Buffer.concat([pending,chunk]);total+=chunk.length;if(total>5*1024**3)throw Error('Expanded TAR exceeds limit');
  while(pending.length>=512){
   if(skip){const n=Math.min(skip,Math.floor(pending.length/512)*512);if(payload)payload.chunks.push(pending.subarray(0,n));pending=pending.subarray(n);skip-=n;
    if(!skip&&payload){const b=Buffer.concat(payload.chunks).subarray(0,payload.size);if(payload.type==='x')Object.assign(meta,parsePax(b));else meta[payload.type==='L'?'path':'linkpath']=str(b);payload=null;}continue;}
   const h=pending.subarray(0,512);pending=pending.subarray(512);
   if(h.every(x=>x===0)){zeros++;continue;}if(zeros)throw Error('Unexpected TAR data after end marker');
   const expected=tarNumber(h.subarray(148,156));let sum=0;for(let i=0;i<512;i++)sum+=i>=148&&i<156?32:h[i];if(sum!==expected)throw Error('Invalid TAR header checksum');
   const size=tarNumber(h.subarray(124,136)),type=String.fromCharCode(h[156]||48);
   skip=Math.ceil(size/512)*512;
   if(['x','L','K'].includes(type)){if(size<1||size>1024*1024)throw Error('Invalid TAR metadata size');payload={type,size,chunks:[]};continue;}
   if(!['0','5','2'].includes(type))throw Error('Unsupported TAR entry type: '+type);
   if(type!=='0'&&size!==0)throw Error('Invalid TAR special entry size');
   const prefix=str(h.subarray(345,500)),name=archivePath(meta.path??(prefix?prefix+'/'+str(h.subarray(0,100)):str(h.subarray(0,100))),root);
   const link=meta.linkpath??str(h.subarray(157,257));meta={};
   if(++seen>100000||entries.has(name))throw Error('Duplicate or excessive TAR entries');
   if(type==='2'){
    if(!link||link.startsWith('/')||link.includes('\\')||/[\x00-\x1f\x7f:]/.test(link))throw Error('Unsafe TAR symlink');
    archivePath(path.posix.normalize(path.posix.join(path.posix.dirname(name),link)),root);
   }
   entries.set(name,{type,link});
  }
 }
 if(skip||pending.length||zeros<2||Object.keys(meta).length||!entries.size)throw Error('Incomplete TAR');
 for(const [name,e] of entries){
  if(name===root&&e.type!=='5')throw Error('Invalid distribution root');
  let parent=path.posix.dirname(name);
  while(parent!=='.'){if(entries.has(parent)&&entries.get(parent).type!=='5')throw Error('TAR entry under non-directory');parent=path.posix.dirname(parent);}
  if(e.type==='2'){
   let target=path.posix.normalize(path.posix.join(path.posix.dirname(name),e.link)),visited=new Set([name]);
   // No symlink ancestors; resolve direct internal link chains before extraction.
   for(;;){let p=path.posix.dirname(target);while(p!=='.'){if(entries.has(p)&&entries.get(p).type!=='5')throw Error('Symlink target traverses non-directory');p=path.posix.dirname(p);}
    if(!entries.has(target)||visited.has(target))throw Error('Missing or cyclic TAR symlink target');
    const next=entries.get(target);if(next.type!=='2')break;visited.add(target);target=archivePath(path.posix.normalize(path.posix.join(path.posix.dirname(target),next.link)),root);
   }
  }
 }
 }finally{input.destroy();stream.destroy();}
}
module.exports.archivePath=archivePath;
module.exports.validateTar=validateTar;
