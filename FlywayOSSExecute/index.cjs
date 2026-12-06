'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn,spawnSync } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { getInput, optionalPathInput, requiredInput, boolInput, taskFail, taskSuccess, parseOptions,
  validateOptions, invocation, flywayLocation, commandAllowed, findOnPath, nativeOptions, parseFlywayVersion, versionBanner } = require(require('node:fs').existsSync(require('node:path').join(__dirname, 'runtime.cjs')) ? './runtime.cjs' : '../shared/runtime.cjs');

// Azure's command parser also recognizes markers embedded within a log line.
// Preserve ordinary diagnostics while neutralizing command delimiters and controls.
function safeLogText(value, multiline = false) {
  const controls = multiline ? /[\x00-\x08\x0b-\x1f\x7f]/g : /[\x00-\x1f\x7f]/g;
  return String(value).replace(/#(?=#)/g, '# ')
    .replace(controls, c => JSON.stringify(c).slice(1, -1));
}
async function relayNativeOutput(source, destination) {
  const decoder = new StringDecoder('utf8');
  let pending = '', endedWithNewline = true;
  const write = async (text) => {
    if (!text) return;
    endedWithNewline = text.endsWith('\n');
    await new Promise((resolve, reject) => destination.write(text, error => error ? reject(error) : resolve()));
  };
  for await (const chunk of source) {
    const text = pending + decoder.write(chunk);
    // Retain the last hash so markers split across chunks are neutralized.
    const safe = safeLogText(text, true);
    pending = text.endsWith('#') ? '#' : '';
    await write(pending ? safe.slice(0, -1) : safe);
  }
  await write(safeLogText(pending + decoder.end(), true));
  if (!endedWithNewline) await write('\n');
}
async function invoke(file,args,options){
  const {executable,argv}=invocation(file,args);
  const child = spawn(executable, argv, { ...options, stdio: ['inherit','pipe','pipe'], shell: false });
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({code,signal}));
  });
  let result;
  try {
    [result] = await Promise.all([exit, relayNativeOutput(child.stdout, process.stdout),
      relayNativeOutput(child.stderr, process.stderr)]);
  } catch (error) {
    child.kill();
    throw error;
  }
  if (result.signal) throw new Error('Flyway interrupted by signal ' + result.signal + '.');
  if (result.code !== 0) throw new Error('Flyway exited with code ' + result.code + '.');
}

async function run() {
  const command = commandAllowed(requiredInput('command'), boolInput('allowClean'));
  const explicitDirectory = optionalPathInput('workingDirectory');
  const directory = path.resolve(explicitDirectory ||
    process.env.SYSTEM_DEFAULTWORKINGDIRECTORY ||
    process.env.BUILD_SOURCESDIRECTORY ||
    process.cwd());
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error(`Scripts directory does not exist: ${directory}`);
  }
  const supplied = optionalPathInput('flywayPath');
  const found = supplied || findOnPath('flyway');
  const executable = found ? path.resolve(found) : '';
  if (!executable || !fs.existsSync(executable)) throw new Error('Flyway not found. Run FlywayOSSInstaller before FlywayOSSExecute or configure flywayPath.');
  const configFile = optionalPathInput('configFile');
  // Never print configuration paths or credentials.
  console.log('Flyway CLI: workingDirectory=' +
    (explicitDirectory ? 'provided' : 'omitted') +
    '; configFile=' + (configFile ? 'provided' : 'omitted') + '.');
  let configPath = '';
  if (configFile) {
    if (/^\$\([^)]+\)$/.test(configFile)) {
      throw new Error('configFile received an unresolved Azure Pipelines variable $(...). Check the DownloadSecureFile@1 output name.');
    }
    configPath = path.resolve(configFile);
    if (!fs.existsSync(configPath) || !fs.statSync(configPath).isFile()) {
      throw new Error('configFile is not an accessible file (nonempty input). Use $(taskName.secureFilePath) after DownloadSecureFile@1 or omit this input.');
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
    console.log('Loading external Flyway configFile (contents hidden).');
  }
  // Env avoids sensitive connection values appearing in the process command line.
  for (const [input, key] of [['url','FLYWAY_URL'], ['user','FLYWAY_USER'], ['password','FLYWAY_PASSWORD']]) {
    const value = getInput(input);
    if (value) env[key] = value;
  }
  console.log(safeLogText(`Running Flyway: ${command}; directory: ${directory}`));
  const call=invocation(executable,['-v']);
  const probe=spawnSync(call.executable,call.argv,{cwd:directory,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,shell:false,windowsHide:true});
  const actual=probe.status===0?parseFlywayVersion(probe.stdout):'unknown';
  console.log(safeLogText(versionBanner([['Flyway Version',actual],['Flyway Path',executable],['Node.js Version',process.versions.node],['Azure Pipelines Agent',process.env.AGENT_VERSION||'unknown']]), true));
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
          console.log('Report saved: '+safeLogText(report));
        }else console.warn('Report not created: '+safeLogText(report));
      }finally{fs.rmSync(stageDir,{recursive:true,force:true});}
    }
  }
}
if (require.main === module) run().then(taskSuccess).catch(error => taskFail(new Error(safeLogText(error instanceof Error ? error.message : 'Unexpected task failure'))));
module.exports = { run, invoke, safeLogText, relayNativeOutput };
