'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const crypto = require('node:crypto');
const {Transform}=require('node:stream');
const {withInstallLock,sha256,writeMarker,validCache,validateTar}=require('./integrity.cjs');
const { pipeline } = require('node:stream/promises');
const { spawn, spawnSync } = require('node:child_process');
const { getInput, requiredInput, taskFail, taskSuccess, versionCheck, releaseVersion, target, downloadUrl, parseFlywayVersion, versionBanner, escapeLogging, safeLogText, relayNativeOutput } = require(require('node:fs').existsSync(require('node:path').join(__dirname, 'runtime.cjs')) ? './runtime.cjs' : '../shared/runtime.cjs');

async function resolveVersion(inputVersion) {
  if (inputVersion !== 'latest') return versionCheck(inputVersion);
  const url = 'https://api.github.com/repos/flyway/flyway/releases/latest';
  const response = await new Promise((resolve, reject) => {
    const req = https.get(url, {timeout: 15000,
      headers: {'User-Agent':'azure-pipelines-flyway-installer','Accept':'application/vnd.github+json',...(process.env.GITHUB_TOKEN?{Authorization:'Bearer '+process.env.GITHUB_TOKEN}:{})}
    }, resolve);
    req.once('timeout', () => req.destroy(new Error('Timed out resolving the latest Flyway release.')));
    req.once('error', reject);
  });
  if (response.statusCode !== 200) {
    response.resume();
    throw new Error(`Failed to resolve the latest Flyway release (HTTP ${response.statusCode}). Pin a version or allow api.github.com through the proxy.`);
  }
  let json = '';
  for await (const chunk of response) {
    json += chunk.toString('utf8');
    if (json.length > 131072) throw new Error('Release response exceeds the size limit.');
  }
  const version = releaseVersion(JSON.parse(json));
  console.log(`Latest stable Flyway version: ${version}`);
  return version;
}
async function exec(file, args, options = {}) {
  const child = spawn(file, args, { ...options, stdio: ['inherit','pipe','pipe'], shell: false });
  const exit = new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('close',(code,signal)=>code===0?resolve():reject(new Error('Flyway extraction command failed (exit '+code+', signal '+(signal||'none')+').')));
  });
  try {
    await Promise.all([exit,relayNativeOutput(child.stdout,process.stdout),relayNativeOutput(child.stderr,process.stderr)]);
  } catch(error) {
    child.kill();
    throw error;
  }
}
async function verifyInstalledFlyway(binary, expected) {
  // The version check runs with the pipeline's default working directory.
  const directory = path.resolve(process.env.SYSTEM_DEFAULTWORKINGDIRECTORY ||
    process.env.BUILD_SOURCESDIRECTORY || process.cwd());
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error('Default pipeline directory not found for flyway -v verification.');
  }
  let executable = binary;
  let args = ['-v'];
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary)) {
    // PowerShell executes Windows .cmd safely, without constructing shell arguments.
    const script = `$ProgressPreference='SilentlyContinue'; & '${binary.replace(/'/g, "''")}' -v; exit $LASTEXITCODE`;
    executable = path.join(process.env.SystemRoot || 'C:\\Windows',
      'System32','WindowsPowerShell','v1.0','powershell.exe');
    args = ['-NoProfile','-NonInteractive','-EncodedCommand',
      Buffer.from(script,'utf16le').toString('base64')];
  }
  console.log(safeLogText(`Verifying installation from ${directory}: flyway -v`));
  const result=spawnSync(executable,args,{cwd:directory,encoding:'utf8',timeout:120000,maxBuffer:1024*1024,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  if(result.stderr){const text=safeLogText(result.stderr,true);process.stderr.write(text.endsWith('\n')?text:text+'\n');}
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('Flyway version check failed (exit '+result.status+').');
  const actual=parseFlywayVersion(result.stdout);
  if(actual==='unknown'||(expected!==undefined&&actual!==expected))throw Error('Flyway version mismatch: expected '+expected+', found '+actual+'.');
  return actual;
}
function authorized(url){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.username||u.password||u.port||!['github.com','api.github.com','githubusercontent.com'].includes(u.hostname)&&!u.hostname.endsWith('.githubusercontent.com'))throw Error('Flyway download host not authorized: '+u.hostname);
 return u;
}
async function request(url, redirects=0){
 if(redirects>6)throw Error('Redirect limit exceeded.');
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
async function officialChecksum(version,url,getMetadata=metadata){
 const release=JSON.parse(await getMetadata('https://api.github.com/repos/flyway/flyway/releases/tags/flyway-'+version));
 const filename=path.basename(new URL(url).pathname);
 const asset=release.assets?.find(a=>a.name===filename&&a.browser_download_url===url);
 if(!asset)throw Error('Official Flyway OSS asset not present in release metadata');
 if(!asset.digest)return null;
 if(!/^sha256:[a-f0-9]{64}$/i.test(asset.digest))throw Error('Invalid official asset digest');
 return asset.digest.slice(7).toLowerCase();
}
async function download(url, destination) {
  const response=await request(url);
  if(response.statusCode!==200){response.resume();throw Error('Flyway download HTTP '+response.statusCode);}
  let size=0;
  const limiter=new Transform({transform(chunk,encoding,callback){size+=chunk.length;callback(size>2*1024*1024*1024?Error('Flyway archive too large'):null,chunk);}});
  await pipeline(response,limiter,fs.createWriteStream(destination,{flags:'wx'}));
}
async function verifySha256(filename, expected) {
  if (!expected) throw new Error('Trusted SHA-256 required. Supply sha256 when an official checksum is unavailable.');
  if (!/^[a-fA-F0-9]{64}$/.test(expected)) throw new Error('sha256 must contain exactly 64 hexadecimal digits.');
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
  const actual = hash.digest('hex');
  if (actual.toLowerCase() !== expected.toLowerCase()) throw new Error('Flyway archive SHA-256 mismatch.');
}
async function extract(filename, destination, root) {
  if(!/^flyway-\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$/.test(root))throw Error('Invalid Flyway archive root');
  if (process.platform === 'win32') {
    const quote = text => String(text).replace(/'/g, "''");
    const script = [
      "$ErrorActionPreference='Stop'",
      "$ProgressPreference='SilentlyContinue'",
      "Add-Type -AssemblyName System.IO.Compression",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      "$zip=[System.IO.Compression.ZipFile]::OpenRead('"+quote(filename)+"')",
      "$dest='"+quote(destination)+"'; $root='"+quote(root)+"'",
      "$seen=[System.Collections.Generic.Dictionary[string,bool]]::new([StringComparer]::OrdinalIgnoreCase); $total=[long]0",
      "try { foreach($e in $zip.Entries){",
      " $n=$e.FullName.TrimEnd('/'); $parts=$n.Split('/'); if(!$n -or $n.Contains('\\') -or $n -match '[\\x00-\\x1f\\x7f:]' -or ($parts | Where-Object { !$_ -or $_ -eq '.' -or $_ -eq '..' -or $_ -match '[. ]$' -or $_ -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])([.]|$)' }) -or ($n -cne $root -and !$n.StartsWith($root+'/',[StringComparison]::Ordinal)) -or $seen.ContainsKey($n)){throw 'Unsafe or duplicate ZIP path'}",
      " $type=($e.ExternalAttributes -shr 16) -band 61440; if(($type -ne 0 -and $type -ne 32768 -and $type -ne 16384) -or ($e.ExternalAttributes -band 1024)){throw 'Unsafe ZIP entry type'}",
      " $isDir=$e.FullName.EndsWith('/'); if(($isDir -and $e.Length -ne 0) -or ($n -ceq $root -and !$isDir) -or ($type -eq 16384 -and !$isDir) -or ($type -eq 32768 -and $isDir)){throw 'Invalid ZIP entry type'}",
      " $seen.Add($n,$isDir); $total+=$e.Length; if($total -gt 5GB -or $seen.Count -gt 100000){throw 'Expanded ZIP exceeds limit'}",
      " }",
      " foreach($n in $seen.Keys){$parent=$n; while($parent.Contains('/')){$parent=$parent.Substring(0,$parent.LastIndexOf('/')); if($seen.ContainsKey($parent) -and !$seen[$parent]){throw 'ZIP entry under non-directory'}}}",
      " } finally {$zip.Dispose()}",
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
  const wantedHash = getInput('sha256').trim();
  if (wantedHash && !/^[a-f0-9]{64}$/i.test(wantedHash)) throw new Error('sha256 must contain 64 hexadecimal characters.');
  const url=downloadUrl(version);
  const { executableSuffix } = target();
  const toolsDir = path.resolve(process.env.AGENT_TOOLSDIRECTORY || path.join(os.homedir(), '.flyway-agent-tools'));
  const cache = path.join(toolsDir, 'flyway', version, `${process.platform}-${process.arch}-oss`);
  const binary = path.join(cache, `flyway${executableSuffix}`);
  const actual=await withInstallLock(cache,async()=>{
    if(await validCache(cache,binary,wantedHash)){
      console.log('Flyway cache SHA-256 integrity verified.');
      return await verifyInstalledFlyway(binary,version);
    }
    const official=await officialChecksum(version,url);
    if(wantedHash&&official&&wantedHash.toLowerCase()!==official)throw Error('Explicit SHA-256 conflicts with official checksum.');
    const expected=wantedHash||official;
    if(!expected)throw Error('Official SHA-256 unavailable; supply a trusted explicit sha256. Installation refused.');
    const temp=fs.mkdtempSync(path.join(path.dirname(cache),'.flyway-install-'));
    try{
      const archive=path.join(temp,process.platform==='win32'?'flyway.zip':'flyway.tar.gz');
      const extracted=path.join(temp,'extract');fs.mkdirSync(extracted);
      console.log('Installing Flyway '+version+' (OSS) for '+process.platform+'/'+process.arch);
      await download(url,archive);
      await verifySha256(archive,expected);
      const archiveHash=await sha256(archive);
      await extract(archive,extracted,'flyway-'+version);
      const source=path.join(extracted,'flyway-'+version),stagedBinary=path.join(source,'flyway'+executableSuffix);
      if(!fs.lstatSync(source).isDirectory()||!fs.lstatSync(stagedBinary).isFile())throw Error('Invalid Flyway distribution.');
      if(process.platform!=='win32')fs.chmodSync(stagedBinary,0o755);
      await writeMarker(source,archiveHash,wantedHash?'explicit':'official');
      const verified=await verifyInstalledFlyway(stagedBinary,version);
      fs.rmSync(cache,{recursive:true,force:true});
      fs.renameSync(source,cache);
      return verified;
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  });
  console.log(versionBanner([['Flyway Version',actual],['Flyway Path',binary]]));
  console.log('##vso[task.setvariable variable=FLYWAY_VERSION;]'+version);
  console.log(`##vso[task.prependpath]${escapeLogging(path.dirname(binary))}`);
  return binary;
}
if (require.main === module) run().then(taskSuccess).catch(taskFail);
module.exports = { run, download, extract, verifySha256, resolveVersion, verifyInstalledFlyway, officialChecksum };
