'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {getInput,optionalPathInput,boolInput,taskFail,taskSuccess,escapeLogging,findOnPath,flywayLocation,invocation,validateOptions,parseFlywayVersion,versionBanner}=require(fs.existsSync(path.join(__dirname,'runtime.cjs'))?'./runtime.cjs':'../shared/runtime.cjs');
const fields=['locations','schemas','defaultSchema','table','environment','encoding','configFileEncoding','sqlMigrationPrefix','repeatableSqlMigrationPrefix','sqlMigrationSeparator','sqlMigrationSuffixes','connectRetries','connectRetriesInterval'];
const pendingStates=new Set(['pending','outdated']);
const appliedStates=new Set(['success','baseline','out of order','outoforder','superseded']);
const failedStates=new Set(['failed','failed (missing)','failed (future)']);
const knownOther=new Set(['above target','below baseline','ignored','missing','future','available','deleted','undone']);
function executeJson(file,args,command,options,launch=spawnSync){
 if(!['info','validate'].includes(command))throw Error('Audit only permits info and validate.');
 const call=invocation(file,[...args,'-outputType=json','-outputLogsInJson=false',command]);
 const result=launch(call.executable,call.argv,{...options,encoding:'utf8',timeout:300000,maxBuffer:16*1024*1024,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
 // Native output may contain DB credentials, URLs, SQL or paths. Never log it.
 if(result.error||result.signal||!Number.isInteger(result.status))throw Error('Flyway '+command+' could not complete.');
 let data;try{data=JSON.parse(String(result.stdout||'').replace(/^\uFEFF/,''));}catch{throw Error('Flyway '+command+' did not return valid JSON (exit '+result.status+').');}
 if(!data||data.operation!==command)throw Error('Unexpected Flyway '+command+' JSON operation.');
 if(command==='info'){
  if(result.status!==0||!Array.isArray(data.migrations)||data.error||data.errorDetails)throw Error('Flyway info failed (exit '+result.status+').');
 }else{
  if(typeof data.validationSuccessful!=='boolean'||!Array.isArray(data.invalidMigrations))throw Error('Invalid Flyway validate JSON (exit '+result.status+').');
  if(data.error)throw Error('Flyway validate returned an operational error.');
  if(data.validationSuccessful&&(result.status!==0||data.invalidMigrations.length||data.errorDetails))throw Error('Inconsistent Flyway validation result.');
  if(!data.validationSuccessful){
   if(!data.invalidMigrations.length)throw Error('Flyway validate failed without migration-level findings (exit '+result.status+').');
   // VALIDATE_ERROR denotes migration findings; other root errors are operational.
   if(data.errorDetails!=null&&data.errorDetails.errorCode!=='VALIDATE_ERROR')throw Error('Flyway validate returned an operational error.');
   if(result.status!==0&&(result.status!==1||data.errorDetails?.errorCode!=='VALIDATE_ERROR'))throw Error('Unexpected Flyway validate exit status '+result.status+'.');
  }
 }
 return data;
}
function summarize(info,validation,policy){
 const counts={applied:0,pending:0,failed:0,other:0,unknown:0};
 for(const m of info.migrations){
  if(!m||typeof m.state!=='string')throw Error('Invalid migration state in Flyway info.');
  const state=m.state.trim().toLowerCase();
  if(pendingStates.has(state))counts.pending++;
  else if(failedStates.has(state))counts.failed++;
  else if(appliedStates.has(state))counts.applied++;
  else if(knownOther.has(state))counts.other++;
  else counts.unknown++;
 }
 const invalid=validation.invalidMigrations.length;
 const validationSuccessful=validation.validationSuccessful===true&&invalid===0;
 const passed=counts.unknown===0&&counts.failed===0&&(!policy.failOnInvalid||validationSuccessful)&&(!policy.failOnPending||counts.pending===0);
 return {schemaVersion:typeof info.schemaVersion==='string'&&/^\d+(?:[._]\d+)*$/.test(info.schemaVersion)?info.schemaVersion:null,counts,invalid,validationSuccessful,policy,passed};
}
function markdown(s){
 return ['# Flyway OSS migration audit','','| Metric | Count |','| --- | ---: |',...Object.entries(s.counts).map(([k,v])=>'| '+k+' | '+v+' |'),'| Invalid | '+s.invalid+' |','','Schema version: '+(s.schemaVersion??'not available'),'','Validation: '+(s.validationSuccessful?'PASSED':'FAILED'),'','Audit policy: '+(s.passed?'PASSED':'FAILED'),''].join('\n');
}
function writeReports(s,parent){
 fs.mkdirSync(parent,{recursive:true});const dir=fs.mkdtempSync(path.join(fs.realpathSync(parent),'flyway-audit-'));
 try{fs.writeFileSync(path.join(dir,'audit.json'),JSON.stringify(s,null,2)+'\n',{flag:'wx',mode:0o600});fs.writeFileSync(path.join(dir,'audit.md'),markdown(s),{flag:'wx',mode:0o600});return dir;}
 catch(e){fs.rmSync(dir,{recursive:true,force:true});throw e;}
}
function run(){
 const explicit=optionalPathInput('workingDirectory'),cwd=path.resolve(explicit||process.env.SYSTEM_DEFAULTWORKINGDIRECTORY||process.env.BUILD_SOURCESDIRECTORY||process.cwd());
 if(!fs.existsSync(cwd)||!fs.statSync(cwd).isDirectory())throw Error('Audit working directory is not accessible.');
 const found=optionalPathInput('flywayPath')||findOnPath('flyway');
 if(!found||!fs.existsSync(found))throw Error('Flyway not found. Run FlywayOSSInstaller@0 first.');
 const file=path.resolve(found),config=optionalPathInput('configFile'),env={...process.env};
 if(config){
  if(/^\$\([^)]+\)$/.test(config)||!fs.existsSync(config)||!fs.statSync(config).isFile())throw Error('Audit configFile is not accessible.');
  env.FLYWAY_CONFIG_FILES=path.resolve(config);
 }
 if(explicit)env.FLYWAY_LOCATIONS=flywayLocation(cwd);
 for(const [input,key] of [['url','FLYWAY_URL'],['user','FLYWAY_USER'],['password','FLYWAY_PASSWORD']]){const v=getInput(input);if(v)env[key]=v;}
 const args=validateOptions(fields.flatMap(name=>{const v=getInput(name);return v?['-'+name+'='+v]:[];}));
 // Force JSON and prevent configured output files from receiving raw DB metadata.
 // Explicit CLI options override environment/config values.
 args.push('-outputFile=');
 const policy={failOnInvalid:boolInput('failOnInvalid',true),failOnPending:boolInput('failOnPending',false)};
 const call=invocation(file,['-v']),probe=spawnSync(call.executable,call.argv,{cwd,env,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,shell:false,windowsHide:true});
 const actual=probe.status===0?parseFlywayVersion(probe.stdout):'unknown';
 console.log(versionBanner([['Flyway Version',actual],['Flyway Path',file],['Node.js Version',process.versions.node],['Azure Pipelines Agent',process.env.AGENT_VERSION||'unknown']]));
 const info=executeJson(file,args,'info',{cwd,env});
 // Allow pending migrations in validation before deployment; the separate pending gate decides whether they are acceptable.
 const validationArgs=args;
 const validation=executeJson(file,[...validationArgs,'-ignoreMigrationPatterns=*:pending'],'validate',{cwd,env});
 const s=summarize(info,validation,policy);
 const parent=path.resolve(optionalPathInput('reportDirectory')||process.env.BUILD_ARTIFACTSTAGINGDIRECTORY||process.env.AGENT_TEMPDIRECTORY||os.tmpdir());
 const dir=writeReports(s,parent);
 for(const [key,value] of Object.entries({auditPassed:s.passed,validationSuccessful:s.validationSuccessful,pendingCount:s.counts.pending,failedCount:s.counts.failed,invalidCount:s.invalid,reportDirectory:dir}))console.log('##vso[task.setvariable variable='+key+';isOutput=true;]'+escapeLogging(value));
 console.log('##vso[task.uploadsummary]'+escapeLogging(path.join(dir,'audit.md')));
 console.log(markdown(s));
 if(!s.passed)throw Error('Flyway OSS audit policy failed; inspect the sanitized audit reports.');
 return s;
}
if(require.main===module)Promise.resolve().then(run).then(taskSuccess).catch(taskFail);
module.exports={executeJson,summarize,markdown,writeReports,run};
