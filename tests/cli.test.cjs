'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cli=path.resolve(__dirname,'../FlywayOSSExecute/index.cjs');
test('CLI clean blocked by default',()=>{
 const r=spawnSync(process.execPath,[cli],{encoding:'utf8',env:{...process.env,INPUT_COMMAND:'clean',INPUT_ALLOWCLEAN:'false'}});
 assert.equal(r.status,1); assert.match(r.stdout+r.stderr,/clean blocked/);
});
test('CLI secrets kept out of argv',{skip:process.platform==='win32'},()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-test-'));
 try {
  const fake=path.join(tmp,'flyway'),out=path.join(tmp,'out.json');
  fs.writeFileSync(fake,'#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FLYWAY_TEST_RESULT,JSON.stringify({args:process.argv.slice(2),password:process.env.FLYWAY_PASSWORD}));\n');
  fs.chmodSync(fake,0o755);
  const r=spawnSync(process.execPath,[cli],{encoding:'utf8',env:{...process.env,INPUT_COMMAND:'migrate',INPUT_WORKINGDIRECTORY:tmp,INPUT_FLYWAYPATH:fake,INPUT_PASSWORD:'test-secret',FLYWAY_TEST_RESULT:out}});
  assert.equal(r.status,0,r.stdout+r.stderr);
  const data=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(data.password,'test-secret');
  assert.ok(!data.args.join(' ').includes('test-secret'));
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});

test('CLI uses secure config via FLYWAY_CONFIG_FILES without exposing secret', {skip:process.platform==='win32'},()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-secure-'));
 try{
  const fake=path.join(tmp,'flyway'),out=path.join(tmp,'captured.json'),config=path.join(tmp,'flyway.conf');
  fs.writeFileSync(config, 'flyway.url=jdbc:postgresql://host/db\nflyway.user=deploy\nflyway.password=only-in-secure-file\n');
  fs.writeFileSync(fake,'#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FLYWAY_TEST_RESULT,JSON.stringify({args:process.argv.slice(2),configFiles:process.env.FLYWAY_CONFIG_FILES}));\n');
  fs.chmodSync(fake,0o755);
  const r=spawnSync(process.execPath,[cli],{encoding:'utf8',env:{
    ...process.env,INPUT_COMMAND:'validate',INPUT_WORKINGDIRECTORY:tmp,INPUT_FLYWAYPATH:fake,INPUT_CONFIGFILE:config,FLYWAY_TEST_RESULT:out
  }});
  assert.equal(r.status,0,r.stdout+r.stderr);
  const data=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(data.configFiles,config);
  assert.ok(!data.args.join(' ').includes('only-in-secure-file'));
  assert.ok(!(r.stdout+r.stderr).includes('only-in-secure-file'));
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('CLI refuses missing configuration file',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-no-config-'));
 try{
  const fake=path.join(tmp,process.platform==='win32'?'flyway.cmd':'flyway');
  fs.writeFileSync(fake,'');
  const r=spawnSync(process.execPath,[cli],{encoding:'utf8',env:{
    ...process.env,INPUT_COMMAND:'validate',INPUT_WORKINGDIRECTORY:tmp,INPUT_FLYWAYPATH:fake,INPUT_CONFIGFILE:path.join(tmp,'missing.conf')
  }});
  assert.equal(r.status,1);
  assert.match(r.stdout+r.stderr,/configFile is not an accessible file/);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});


test('CLI with both optional paths omitted preserves Flyway defaults and auto-discovery', {skip:process.platform==='win32'}, () => {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-autoconfig-'));
  try {
    const file=path.join(tmp,'flyway'),result=path.join(tmp,'result.json');
    fs.writeFileSync(path.join(tmp,'flyway.conf'),'flyway.locations=filesystem:sql\n');
    fs.writeFileSync(file,'#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FLYWAY_TEST_RESULT, JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2), locations:process.env.FLYWAY_LOCATIONS,configFiles:process.env.FLYWAY_CONFIG_FILES}));\n');
    fs.chmodSync(file,0o755);
    const env={...process.env,INPUT_COMMAND:'validate',INPUT_FLYWAYPATH:file,
      SYSTEM_DEFAULTWORKINGDIRECTORY:tmp,FLYWAY_TEST_RESULT:result};
    delete env.INPUT_WORKINGDIRECTORY;
    delete env.INPUT_CONFIGFILE;
    delete env.FLYWAY_LOCATIONS;
    delete env.FLYWAY_CONFIG_FILES;
    const proc=spawnSync(process.execPath,[cli],{encoding:'utf8',env});
    assert.equal(proc.status,0,proc.stdout+proc.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(result,'utf8')),{cwd:tmp,args:['validate']});
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});
test('Explicit workingDirectory preserves legacy migration location', {skip:process.platform==='win32'}, () => {
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-override-'));
 try {
  const binary=path.join(tmp,'flyway'),out=path.join(tmp,'out.json'),sql=path.join(tmp,'db');
  fs.mkdirSync(sql);
  fs.writeFileSync(binary,'#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FLYWAY_TEST_RESULT, JSON.stringify({cwd:process.cwd(),locations:process.env.FLYWAY_LOCATIONS}));\n');
  fs.chmodSync(binary,0o755);
  const proc=spawnSync(process.execPath,[cli],{encoding:'utf8',env:{...process.env,INPUT_COMMAND:'info',INPUT_WORKINGDIRECTORY:sql,INPUT_FLYWAYPATH:binary,FLYWAY_TEST_RESULT:out}});
  assert.equal(proc.status,0,proc.stdout+proc.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(out,'utf8')),{cwd:sql,locations:'filesystem:'+sql});
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});


test('CLI accepts blank, whitespace and quoted-empty optional paths without injecting Flyway settings',
  { skip: process.platform === 'win32' }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyway-optional-'));
  try {
    const binary = path.join(tmp, 'flyway'), resultPath = path.join(tmp, 'result.json');
    fs.writeFileSync(binary, '#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FLYWAY_TEST_RESULT,JSON.stringify({args:process.argv.slice(2),configFiles:process.env.FLYWAY_CONFIG_FILES,locations:process.env.FLYWAY_LOCATIONS}));\n');
    fs.chmodSync(binary, 0o755);
    for (const value of ['', '  ', '""', "''"]) {
      const env = { ...process.env, INPUT_COMMAND: 'validate', INPUT_CONFIGFILE: value,
        INPUT_WORKINGDIRECTORY: value, INPUT_FLYWAYPATH: binary,
        SYSTEM_DEFAULTWORKINGDIRECTORY: tmp, FLYWAY_TEST_RESULT: resultPath };
      delete env.FLYWAY_LOCATIONS;
      delete env.FLYWAY_CONFIG_FILES;
      const proc = spawnSync(process.execPath, [cli], { encoding: 'utf8', env });
      assert.equal(proc.status, 0, proc.stdout + proc.stderr);
      assert.deepEqual(JSON.parse(fs.readFileSync(resultPath, 'utf8')), { args: ['validate'] });
      assert.match(proc.stdout, /configFile=omitted/);
      assert.match(proc.stdout, /workingDirectory=omitted/);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('CLI detects unresolved configFile macro without exposing the supplied string',
  { skip: process.platform === 'win32' }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyway-unresolved-'));
  try {
    const binary = path.join(tmp, 'flyway');
    fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(binary, 0o755);
    const env = { ...process.env, INPUT_COMMAND: 'validate',
      INPUT_CONFIGFILE: '$(notDefined.secureFilePath)', INPUT_FLYWAYPATH: binary,
      SYSTEM_DEFAULTWORKINGDIRECTORY: tmp };
    const proc = spawnSync(process.execPath, [cli], { encoding: 'utf8', env });
    assert.equal(proc.status, 1);
    assert.match(proc.stdout + proc.stderr, /unresolved Azure Pipelines variable/);
    assert.doesNotMatch(proc.stdout + proc.stderr, /notDefined/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('report no-clobber, explicit overwrite and protected input files',{skip:process.platform==='win32'},()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-report-'));
 try{
  const binary=path.join(tmp,'flyway'),config=path.join(tmp,'flyway.conf'),report=path.join(tmp,'report.json');
  fs.writeFileSync(config,'original config');
  fs.writeFileSync(binary,'#!/usr/bin/env node\nconst p=process.argv.find(a=>a.startsWith("-outputFile="));if(p)require("node:fs").writeFileSync(p.slice(12),"new report");\n',{mode:0o755});
  fs.writeFileSync(report,'old');
  const run=(file,overwrite)=>spawnSync(process.execPath,[cli],{encoding:'utf8',env:{...process.env,INPUT_COMMAND:'info',INPUT_WORKINGDIRECTORY:tmp,INPUT_FLYWAYPATH:binary,INPUT_CONFIGFILE:config,INPUT_OUTPUTFILE:file,INPUT_OVERWRITE:String(overwrite)}});
  assert.equal(run(report,false).status,1);assert.equal(fs.readFileSync(report,'utf8'),'old');
  const ok=run(report,true);assert.equal(ok.status,0,ok.stdout+ok.stderr);assert.equal(fs.readFileSync(report,'utf8'),'new report');
  assert.equal(run(config,true).status,1);assert.equal(fs.readFileSync(config,'utf8'),'original config');
  const link=path.join(tmp,'link.json');fs.symlinkSync(config,link);assert.equal(run(link,true).status,1);
  fs.unlinkSync(link);fs.linkSync(config,link);assert.equal(run(link,true).status,1);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test('native output neutralizes Azure command markers even across UTF-8 chunks',async()=>{
 const {safeLogText,relayNativeOutput}=require('../FlywayOSSExecute/index.cjs');
 const {Readable,Writable}=require('node:stream');
 const marker='##vso[task.setvariable variable=unexpected;]changed';
 const text='ordinary snowman \u2603\n'+marker+'\r##[error]message\n###vso[other]last#';
 const bytes=Buffer.from(text);
 let output='';
 const sink=new Writable({write(chunk,encoding,done){output+=chunk.toString();done();}});
 await relayNativeOutput(Readable.from([...bytes].map(b=>Buffer.from([b]))),sink);
 assert.doesNotMatch(output,/##(?:vso\[|\[)/i);
 assert.match(output,/ordinary snowman \u2603\n/);
 assert.match(output,/# #vso\[task.setvariable/);
 assert.match(output,/last#\n$/);
 assert.doesNotMatch(safeLogText('path\n'+marker),/[\r\n]|##vso\[/);
});
test('Execute filters native stdout and stderr and preserves a failing exit status',{skip:process.platform==='win32'},()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'flyway-log-'));
 try{
  const dir=path.join(tmp,'db\n##vso[task.setvariable variable=unexpected;]path');
  fs.mkdirSync(dir);
  const fake=path.join(tmp,'flyway');
  fs.writeFileSync(fake,'#!/usr/bin/env node\nif(process.argv.includes("-v")){console.log("Flyway 13.11.1");}else{console.log("##vso[task.setvariable variable=unexpected;]native");console.error("##[error]native");process.exitCode=7;}\n',{mode:0o755});
  const r=spawnSync(process.execPath,[cli],{encoding:'utf8',env:{...process.env,INPUT_COMMAND:'info',INPUT_WORKINGDIRECTORY:dir,INPUT_FLYWAYPATH:fake}});
  assert.equal(r.status,1);
  assert.doesNotMatch(r.stdout+r.stderr,/##vso\[task.setvariable|##\[error\]native/);
  assert.match(r.stdout+r.stderr,/Flyway exited with code 7/);
  assert.match(r.stdout,/# #vso\[task.setvariable/);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test('native relay matches the whole-string sanitizer at every byte split',async()=>{
 const {safeLogText,relayNativeOutput}=require('../shared/runtime.cjs');
 const {Readable,Writable}=require('node:stream');
 for(const text of ['#','##','###','####','a##vso[task.setvariable variable=x;]changed\n##[error]x','\u2603###\r#\n','hash#end#']){
  const bytes=Buffer.from(text),safe=safeLogText(text,true),expected=safe.endsWith('\n')?safe:safe+'\n';
  for(let split=0;split<=bytes.length;split++){
   let output='';
   const sink=new Writable({write(chunk,encoding,done){output+=chunk.toString();done();}});
   await relayNativeOutput(Readable.from([bytes.subarray(0,split),bytes.subarray(split)]),sink);
   assert.equal(output,expected,'split '+split);
   assert.doesNotMatch(output,/##(?:vso\[|\[)/i);
  }
 }
});
