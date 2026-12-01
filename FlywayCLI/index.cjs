'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn,spawnSync } = require('node:child_process');
const {randomUUID}=require('node:crypto');
const { getInput, optionalPathInput, requiredInput, boolInput, taskFail, taskSuccess, parseOptions,
  validateOptions, flywayLocation, commandAllowed, findOnPath, nativeOptions, parseFlywayVersion, versionBanner } = require(require('node:fs').existsSync(require('node:path').join(__dirname, 'runtime.cjs')) ? './runtime.cjs' : '../shared/runtime.cjs');

function invocation(file,args) {
  // .cmd wrappers require a Windows command interpreter; PowerShell receives only a
  // base64-encoded script with JSON-decoded arguments (no shell string interpolation).
  let executable = file;
  let argv = args;
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(file)) {
    const json = JSON.stringify({ file, args });
    const payload = Buffer.from(json, 'utf8').toString('base64');
    const script = `$ProgressPreference='SilentlyContinue'; $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}')) | ConvertFrom-Json; $exe = [string]$p.file; $argv = [string[]]@($p.args); & $exe @argv; exit $LASTEXITCODE`;
    executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    argv = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
  }
  return {executable,argv};
}
async function invoke(file,args,options){
  const {executable,argv}=invocation(file,args);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, argv, { stdio: 'inherit', shell: false, ...options });
    child.on('error', reject);
    child.on('close', (code, signal) => signal
      ? reject(new Error(`Flyway interrompido por sinal ${signal}.`))
      : code === 0 ? resolve() : reject(new Error(`Flyway retornou código ${code}.`)));
  });
}

async function run() {
  const command = commandAllowed(requiredInput('command'), boolInput('allowClean'));
  const explicitDirectory = optionalPathInput('workingDirectory');
  const directory = path.resolve(explicitDirectory ||
    process.env.SYSTEM_DEFAULTWORKINGDIRECTORY ||
    process.env.BUILD_SOURCESDIRECTORY ||
    process.cwd());
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error(`Diretório de scripts inexistente: ${directory}`);
  }
  const supplied = optionalPathInput('flywayPath');
  const found = supplied || findOnPath('flyway');
  const executable = found ? path.resolve(found) : '';
  if (!executable || !fs.existsSync(executable)) throw new Error('Flyway não encontrado. Execute a task FlywayInstaller antes de FlywayCLI ou configure flywayPath.');
  const configFile = optionalPathInput('configFile');
  // Never print configuration paths or credentials.
  console.log('Flyway CLI: workingDirectory=' +
    (explicitDirectory ? 'informado' : 'omitido') +
    '; configFile=' + (configFile ? 'informado' : 'omitido') + '.');
  let configPath = '';
  if (configFile) {
    if (/^\$\([^)]+\)$/.test(configFile)) {
      throw new Error('configFile recebeu uma variável $(...) não resolvida pelo Azure Pipelines. Confira o nome da saída do DownloadSecureFile@1.');
    }
    configPath = path.resolve(configFile);
    if (!fs.existsSync(configPath) || !fs.statSync(configPath).isFile()) {
      throw new Error('configFile não é um arquivo acessível (a task recebeu valor não vazio). Utilize $(nomeDaTask.secureFilePath) após DownloadSecureFile@1 ou omita este input.');
    }
  }
  const args = nativeOptions();
  const outputIndex=args.findIndex(a=>/^--?(?:flyway\.)?outputFile=/i.test(a));
  let report=null,stage=null,stageDir=null;
  const overwrite=boolInput('overwrite');
  function validateReport(){
    let stat;
    try{stat=fs.lstatSync(report);}catch(e){if(e.code==='ENOENT')return;throw e;}
    if(!stat.isFile()||stat.nlink!==1)throw Error('Output is not an independent regular file');
    for(const input of [executable,configPath].filter(Boolean)){
      const a=fs.statSync(input);if(a.dev===stat.dev&&a.ino===stat.ino)throw Error('Report must not overwrite executable or configuration');
    }
    if(!overwrite)throw Error('outputFile already exists; refusing to overwrite: '+report);
  }
  if(outputIndex!==-1){
    if(args.filter(a=>/^--?(?:flyway\.)?outputFile(?:=|$)/i.test(a)).length!==1)throw Error('Duplicate outputFile');
    const value=args[outputIndex].slice(args[outputIndex].indexOf('=')+1);
    if(!value)throw Error('outputFile cannot be empty');
    report=path.resolve(directory,value);
    fs.mkdirSync(path.dirname(report),{recursive:true});
    report=path.join(fs.realpathSync(path.dirname(report)),path.basename(report));
    validateReport();
    stageDir=fs.mkdtempSync(path.join(path.dirname(report),'.flyway-report-'));
    stage=path.join(stageDir,'report.tmp');
    args[outputIndex]='-outputFile='+stage;
  }
  // Omitted workingDirectory: keep Flyway's own locations and auto-discovery.
  const env = { ...process.env };
  if (explicitDirectory) {
    // Retain v1 behavior when users explicitly choose a migration SQL folder.
    env.FLYWAY_LOCATIONS = flywayLocation(directory);
  }
  if (configPath) {
    env.FLYWAY_CONFIG_FILES = configPath;
    console.log('Carregando Flyway configFile externo (conteúdo não exibido).');
  }
  // Env avoids sensitive connection values appearing in the process command line.
  for (const [input, key] of [['url','FLYWAY_URL'], ['user','FLYWAY_USER'], ['password','FLYWAY_PASSWORD']]) {
    const value = getInput(input);
    if (value) env[key] = value;
  }
  console.log(`Executando Flyway: ${command}; diretório: ${directory}`);
  const call=invocation(executable,['-v']);
  const probe=spawnSync(call.executable,call.argv,{cwd:directory,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,shell:false,windowsHide:true});
  const actual=probe.status===0?parseFlywayVersion(probe.stdout):'unknown';
  console.log(versionBanner([['Flyway Version',actual],['Flyway Path',executable],['Node.js Version',process.versions.node],['Azure Pipelines Agent',process.env.AGENT_VERSION||'unknown']]));
  try {
    const operation=command==='help'?'-?':command==='version'?'-v':command;
    await invoke(executable, [...args,operation], { cwd: directory, env });
  }finally{
    if(stage){
      try{
        if(fs.existsSync(stage)){
          const stat=fs.lstatSync(stage);
          if(!stat.isFile()||stat.nlink!==1)throw Error('Invalid Flyway report staging file');
          validateReport();
          if(overwrite)fs.renameSync(stage,report);else fs.linkSync(stage,report);
          console.log('Report saved: '+report);
        }else console.warn('Report not created: '+report);
      }finally{fs.rmSync(stageDir,{recursive:true,force:true});}
    }
  }
}
if (require.main === module) run().then(taskSuccess).catch(taskFail);
module.exports = { run, invoke };
