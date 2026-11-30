'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const crypto = require('node:crypto');
const {Transform}=require('node:stream');
const {withInstallLock,sha256,writeMarker,validCache,validateTar}=require('./integrity.cjs');
const { pipeline } = require('node:stream/promises');
const { spawn } = require('node:child_process');
const { getInput, requiredInput, taskFail, taskSuccess, versionCheck, releaseVersion, target, downloadUrl, banner, escapeLogging } = require(require('node:fs').existsSync(require('node:path').join(__dirname, 'runtime.cjs')) ? './runtime.cjs' : '../shared/runtime.cjs');

async function resolveVersion(inputVersion) {
  if (inputVersion !== 'latest') return versionCheck(inputVersion);
  const url = 'https://api.github.com/repos/flyway/flyway/releases/latest';
  const response = await new Promise((resolve, reject) => {
    const req = https.get(url, {timeout: 15000,
      headers: {'User-Agent':'azure-pipelines-flyway-installer','Accept':'application/vnd.github+json',...(process.env.GITHUB_TOKEN?{Authorization:'Bearer '+process.env.GITHUB_TOKEN}:{})}
    }, resolve);
    req.once('timeout', () => req.destroy(new Error('Timeout ao consultar o latest Flyway.')));
    req.once('error', reject);
  });
  if (response.statusCode !== 200) {
    response.resume();
    throw new Error(`Falha ao consultar latest do Flyway (HTTP ${response.statusCode}). Fixe uma versão ou libere api.github.com no proxy.`);
  }
  let json = '';
  for await (const chunk of response) {
    json += chunk.toString('utf8');
    if (json.length > 131072) throw new Error('Resposta de release excessivamente grande.');
  }
  const version = releaseVersion(JSON.parse(json));
  console.log(`Versão estável latest do Flyway: ${version}`);
  return version;
}
async function exec(file, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'inherit', shell: false, ...options });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Falha ao executar ${path.basename(file)} (exit ${code}).`)));
  });
}
async function verifyInstalledFlyway(binary) {
  // The version check runs with the pipeline's default working directory.
  const directory = path.resolve(process.env.SYSTEM_DEFAULTWORKINGDIRECTORY ||
    process.env.BUILD_SOURCESDIRECTORY || process.cwd());
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error('Diretório padrão do pipeline não encontrado para verificar flyway -v.');
  }
  let executable = binary;
  let args = ['-v'];
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary)) {
    // PowerShell executes Windows .cmd safely, without constructing shell arguments.
    const script = `& '${binary.replace(/'/g, "''")}' -v; exit $LASTEXITCODE`;
    executable = path.join(process.env.SystemRoot || 'C:\\Windows',
      'System32','WindowsPowerShell','v1.0','powershell.exe');
    args = ['-NoProfile','-NonInteractive','-EncodedCommand',
      Buffer.from(script,'utf16le').toString('base64')];
  }
  console.log(`Testando instalação a partir de ${directory}: flyway -v`);
  await exec(executable, args, { cwd: directory });
  console.log('Verificação da versão do Flyway concluída.');
}
function authorized(url){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.username||u.password||u.port||!['github.com','api.github.com','repo1.maven.org','repo.maven.apache.org','download.red-gate.com'].includes(u.hostname)&&!u.hostname.endsWith('.githubusercontent.com')&&!u.hostname.endsWith('.red-gate.com'))throw Error('Flyway download host not authorized: '+u.hostname);
 return u;
}
async function request(url, redirects=0){
 if(redirects>6)throw Error('Limite de redirecionamentos excedido.');
 const u=authorized(url),headers={'User-Agent':'azure-pipelines-flyway-installer','Accept':'application/vnd.github+json'};
 if(u.hostname==='api.github.com'&&process.env.GITHUB_TOKEN)headers.Authorization='Bearer '+process.env.GITHUB_TOKEN;
 const response=await new Promise((resolve,reject)=>{
  const req=https.get(u,{headers,timeout:120000},resolve);
  req.once('error',reject);req.once('timeout',()=>req.destroy(Error('Timeout Flyway download')));
 });
 if([301,302,303,307,308].includes(response.statusCode)){
  const next=response.headers.location;response.resume();if(!next)throw Error('Redirect without Location');return request(new URL(next,u).href,redirects+1);
 }
 return response;
}
async function metadata(url,allowMissing=false){
 const response=await request(url);
 if(allowMissing&&[404,410].includes(response.statusCode)){response.resume();return null;}
 if(response.statusCode!==200){response.resume();throw Error('Flyway metadata HTTP '+response.statusCode);}
 let size=0;const chunks=[];
 for await(const chunk of response){size+=chunk.length;if(size>4*1024*1024)throw Error('Flyway metadata too large');chunks.push(chunk);}
 return Buffer.concat(chunks).toString('utf8');
}
async function officialChecksum(version,edition,url,getMetadata=metadata){
 if(edition==='community'&&new URL(url).hostname==='github.com'){
  const release=JSON.parse(await getMetadata('https://api.github.com/repos/flyway/flyway/releases/tags/flyway-'+version));
  const filename=path.basename(new URL(url).pathname);
  const asset=release.assets?.find(a=>a.name===filename&&a.browser_download_url===url);
  if(!asset)throw Error('Official Flyway asset not present in release metadata');
  if(asset.digest){
   if(!/^sha256:[a-f0-9]{64}$/i.test(asset.digest))throw Error('Invalid official asset digest');
   return asset.digest.slice(7).toLowerCase();
  }
  return null;
 }
 const body=await getMetadata(url+'.sha256',true);
 if(body===null)return null;
 const match=body.trim().match(/^([a-f0-9]{64})(?:\s+\*?[^\r\n]+)?$/i);
 if(!match)throw Error('Invalid official Flyway SHA-256 sidecar');
 return match[1].toLowerCase();
}
async function download(url, destination) {
  const response=await request(url);
  if(response.statusCode!==200){response.resume();throw Error('Flyway download HTTP '+response.statusCode);}
  let size=0;
  const limiter=new Transform({transform(chunk,encoding,callback){size+=chunk.length;callback(size>2*1024*1024*1024?Error('Flyway archive too large'):null,chunk);}});
  await pipeline(response,limiter,fs.createWriteStream(destination,{flags:'wx'}));
}
async function verifySha256(filename, expected) {
  if (!expected) throw new Error('SHA-256 confiável obrigatório. Informe sha256 quando o fornecedor não disponibilizar um checksum oficial.');
  if (!/^[a-fA-F0-9]{64}$/.test(expected)) throw new Error('sha256 deve conter exatamente 64 dígitos hexadecimais.');
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
  const actual = hash.digest('hex');
  if (actual.toLowerCase() !== expected.toLowerCase()) throw new Error('SHA-256 do pacote Flyway não confere!');
}
async function extract(filename, destination, root) {
  if(!/^flyway-\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$/.test(root))throw Error('Invalid Flyway archive root');
  if (process.platform === 'win32') {
    const quote = text => String(text).replace(/'/g, "''");
    const script = [
      "$ErrorActionPreference='Stop'",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      "$zip=[System.IO.Compression.ZipFile]::OpenRead('"+quote(filename)+"')",
      "$dest='"+quote(destination)+"'; $root='"+quote(root)+"'",
      "$seen=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase); $total=[long]0",
      "try { foreach($e in $zip.Entries){",
      " $n=$e.FullName.TrimEnd('/'); $parts=$n.Split('/'); if(!$n -or $n.Contains('\\') -or $n -match '[\\x00-\\x1f\\x7f:]' -or ($parts | Where-Object { !$_ -or $_ -eq '.' -or $_ -eq '..' -or $_ -match '[. ]async function run() {
  const version = await resolveVersion(getInput('flywayVersion', 'latest').trim() || 'latest');
  const edition = getInput('edition', 'redgate').trim();
  if (!['redgate', 'community'].includes(edition)) throw new Error('Distribuição deve ser redgate ou community.');
  const wantedHash = getInput('sha256').trim();
  if (wantedHash && !/^[a-f0-9]{64}$/i.test(wantedHash)) throw new Error('sha256 deve ter 64 caracteres hexadecimais.');
  const { executableSuffix } = target();
  const toolsDir = process.env.AGENT_TOOLSDIRECTORY || path.join(os.homedir(), '.flyway-agent-tools');
  const cache = path.join(toolsDir, 'flyway', version, `${process.platform}-${process.arch}-${edition}`);
  const binary = path.join(cache, `flyway${executableSuffix}`);
  await withInstallLock(cache,async()=>{
    if(await validCache(cache,binary,wantedHash)){
      console.log('Flyway cache SHA-256 integrity verified.');
      await verifyInstalledFlyway(binary);
      return;
    }
    const url=downloadUrl(version,edition);
    const official=await officialChecksum(version,edition,url);
    if(wantedHash&&official&&wantedHash.toLowerCase()!==official)throw Error('Explicit SHA-256 conflicts with official checksum.');
    const expected=wantedHash||official;
    if(!expected)throw Error('Official SHA-256 unavailable; supply a trusted explicit sha256. Installation refused.');
    const temp=fs.mkdtempSync(path.join(path.dirname(cache),'.flyway-install-'));
    try{
      const archive=path.join(temp,process.platform==='win32'?'flyway.zip':'flyway.tar.gz');
      const extracted=path.join(temp,'extract');fs.mkdirSync(extracted);
      console.log('Installing Flyway '+version+' ('+edition+') for '+process.platform+'/'+process.arch);
      await download(url,archive);
      await verifySha256(archive,expected);
      const archiveHash=await sha256(archive);
      await extract(archive,extracted,'flyway-'+version);
      const source=path.join(extracted,'flyway-'+version),stagedBinary=path.join(source,'flyway'+executableSuffix);
      if(!fs.lstatSync(source).isDirectory()||!fs.lstatSync(stagedBinary).isFile())throw Error('Invalid Flyway distribution.');
      if(process.platform!=='win32')fs.chmodSync(stagedBinary,0o755);
      await writeMarker(source,archiveHash,wantedHash?'explicit':'official');
      await verifyInstalledFlyway(stagedBinary);
      fs.rmSync(cache,{recursive:true,force:true});
      fs.renameSync(source,cache);
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  });
  banner(require('./task.json'),version);
  console.log('##vso[task.setvariable variable=FLYWAY_VERSION;]'+version);
  console.log(`##vso[task.prependpath]${escapeLogging(path.dirname(binary))}`);
  console.log(`Flyway preparado: ${binary}`);
  return binary;
}
if (require.main === module) run().then(taskSuccess).catch(taskFail);
module.exports = { run, download, extract, verifySha256, resolveVersion, verifyInstalledFlyway, officialChecksum };
 -or $_ -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])([.]|$)' }) -or ($n -cne $root -and !$n.StartsWith($root+'/',[StringComparison]::Ordinal)) -or !$seen.Add($n)){throw 'Unsafe or duplicate ZIP path'}",
      " $type=($e.ExternalAttributes -shr 16) -band 61440; if(($type -ne 0 -and $type -ne 32768 -and $type -ne 16384) -or ($e.ExternalAttributes -band 1024)){throw 'Unsafe ZIP entry type'}",
      " $total+=$e.Length; if($total -gt 5GB -or $seen.Count -gt 100000){throw 'Expanded ZIP exceeds limit'}",
      " } } finally {$zip.Dispose()}",
      "[System.IO.Compression.ZipFile]::ExtractToDirectory('"+quote(filename)+"',$dest)"
    ].join('\n');
    const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    await exec(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]);
  } else {
    await validateTar(filename,root);
    await exec('tar', ['-xzf', filename, '-C', destination,'--no-same-owner','--no-same-permissions']);
  }
}
async function run() {
  const version = await resolveVersion(getInput('flywayVersion', 'latest').trim() || 'latest');
  const edition = getInput('edition', 'redgate').trim();
  if (!['redgate', 'community'].includes(edition)) throw new Error('Distribuição deve ser redgate ou community.');
  const wantedHash = getInput('sha256').trim();
  if (wantedHash && !/^[a-f0-9]{64}$/i.test(wantedHash)) throw new Error('sha256 deve ter 64 caracteres hexadecimais.');
  const { executableSuffix } = target();
  const toolsDir = process.env.AGENT_TOOLSDIRECTORY || path.join(os.homedir(), '.flyway-agent-tools');
  const cache = path.join(toolsDir, 'flyway', version, `${process.platform}-${process.arch}-${edition}`);
  const binary = path.join(cache, `flyway${executableSuffix}`);
  await withInstallLock(cache,async()=>{
    if(await validCache(cache,binary,wantedHash)){
      console.log('Flyway cache SHA-256 integrity verified.');
      await verifyInstalledFlyway(binary);
      return;
    }
    const url=downloadUrl(version,edition);
    const official=await officialChecksum(version,edition,url);
    if(wantedHash&&official&&wantedHash.toLowerCase()!==official)throw Error('Explicit SHA-256 conflicts with official checksum.');
    const expected=wantedHash||official;
    if(!expected)throw Error('Official SHA-256 unavailable; supply a trusted explicit sha256. Installation refused.');
    const temp=fs.mkdtempSync(path.join(path.dirname(cache),'.flyway-install-'));
    try{
      const archive=path.join(temp,process.platform==='win32'?'flyway.zip':'flyway.tar.gz');
      const extracted=path.join(temp,'extract');fs.mkdirSync(extracted);
      console.log('Installing Flyway '+version+' ('+edition+') for '+process.platform+'/'+process.arch);
      await download(url,archive);
      await verifySha256(archive,expected);
      const archiveHash=await sha256(archive);
      await extract(archive,extracted,'flyway-'+version);
      const source=path.join(extracted,'flyway-'+version),stagedBinary=path.join(source,'flyway'+executableSuffix);
      if(!fs.lstatSync(source).isDirectory()||!fs.lstatSync(stagedBinary).isFile())throw Error('Invalid Flyway distribution.');
      if(process.platform!=='win32')fs.chmodSync(stagedBinary,0o755);
      await writeMarker(source,archiveHash,wantedHash?'explicit':'official');
      await verifyInstalledFlyway(stagedBinary);
      fs.rmSync(cache,{recursive:true,force:true});
      fs.renameSync(source,cache);
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  });
  banner(require('./task.json'),version);
  console.log('##vso[task.setvariable variable=FLYWAY_VERSION;]'+version);
  console.log(`##vso[task.prependpath]${escapeLogging(path.dirname(binary))}`);
  console.log(`Flyway preparado: ${binary}`);
  return binary;
}
if (require.main === module) run().then(taskSuccess).catch(taskFail);
module.exports = { run, download, extract, verifySha256, resolveVersion, verifyInstalledFlyway, officialChecksum };
