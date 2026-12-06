'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../shared/runtime.cjs');
test('versions reject traversal', () => {
  assert.equal(r.versionCheck('13.11.1'), '13.11.1');
  assert.throws(() => r.versionCheck('../x'));
});
test('Flyway OSS URL and platforms', () => {
  assert.equal(r.downloadUrl('13.10.3','linux','x64'),
    'https://github.com/flyway/flyway/releases/download/flyway-13.10.3/flyway-commandline-13.10.3-linux-x64.tar.gz');
  assert.equal(r.downloadUrl('11.9.0','linux','x64'),
    'https://github.com/flyway/flyway/releases/download/flyway-11.9.0/flyway-commandline-11.9.0-linux-x64.tar.gz');
  assert.throws(()=>r.downloadUrl('11.8.2','linux','x64'),/11.9.0/);
  assert.equal(r.downloadUrl('13.10.3','win32','x64'),
    'https://github.com/flyway/flyway/releases/download/flyway-13.10.3/flyway-commandline-13.10.3-windows-x64.zip');
  assert.throws(() => r.target('linux','arm64'));
});
test('options handle quoted text and block secrets', () => {
  assert.deepEqual(r.parseOptions('-encoding=UTF-8 -placeholders.label="two words"'), ['-encoding=UTF-8','-placeholders.label=two words']);
  assert.throws(() => r.validateOptions(['-password=secret']));
});
test('clean denied by default', () => {
  assert.throws(() => r.commandAllowed('clean'));
  assert.equal(r.commandAllowed('clean',true),'clean');
});

test('latest parses stable Flyway release tag', () => {
  assert.equal(r.releaseVersion({tag_name:'flyway-13.11.1',prerelease:false,draft:false}), '13.11.1');
  assert.throws(() => r.releaseVersion({tag_name:'flyway-13.11.1-rc1',prerelease:true}));
  assert.throws(() => r.releaseVersion({tag_name:'invalid'}));
  assert.throws(() => r.releaseVersion({}), /Flyway release response is missing tag_name\./);
});

test('native fields preserve omission, explicit false/zero, reject duplicate and credential options',()=>{
 const read=(n,d='')=>({outputType:'json',outOfOrder:'false',connectRetries:'0'}[n]??d);
 assert.deepEqual(r.nativeOptions(read),['-outputType=json','-outOfOrder=false','-connectRetries=0']);
 assert.throws(()=>r.nativeOptions((n,d='')=>({commandOptions:'-outputType=json',outputType:'json'}[n]??d)),/Duplicate/);
 assert.throws(()=>r.validateOptions(['clean']),/additional commands/);
 assert.throws(()=>r.validateOptions(['-environments.prod.password=secret']),/Credentials/);
 assert.throws(()=>r.commandAllowed('undo'),/not allowed/);
 assert.throws(()=>r.commandAllowed('undo',false,true),/not allowed/);
});

test('official SHA-256 source validates OSS asset digest',async()=>{
 const {officialChecksum}=require('../FlywayOSSInstaller/index.cjs');
 const version='13.11.1',url='https://github.com/flyway/flyway/releases/download/flyway-'+version+'/flyway-commandline-'+version+'-linux-x64.tar.gz',digest='a'.repeat(64);
 const asset={name:url.split('/').pop(),browser_download_url:url,digest:'sha256:'+digest};
 assert.equal(await officialChecksum(version,url,async()=>JSON.stringify({assets:[asset]})),digest);
 await assert.rejects(officialChecksum(version,url,async()=>JSON.stringify({assets:[{...asset,digest:'invalid'}]})),/Invalid official/);
 assert.equal(await officialChecksum(version,url,async()=>JSON.stringify({assets:[{...asset,digest:null}]})),null);
 assert.throws(()=>r.validateOptions(['-outputFile']),/requires/);
});

test('Flyway banner parses version and aligns absolute path without exposing extra version output',()=>{
 const {parseFlywayVersion,versionBanner}=require('../shared/runtime.cjs');
 const assert=require('node:assert/strict'),path=require('node:path');
 assert.equal(parseFlywayVersion('Flyway OSS Edition 13.11.1\nMore details'),'13.11.1');
 assert.equal(parseFlywayVersion('Flyway 13.11.1'),'13.11.1');
 assert.equal(parseFlywayVersion('unrecognized output'),'unknown');
 const file=path.resolve('flyway.cmd'),lines=versionBanner([['Flyway Version','13.11.1'],['Flyway Path',file]]).split('\n');
 assert.equal(lines[0],'='.repeat(78));assert.equal(lines.at(-1),lines[0]);assert.equal(lines[1].indexOf(':'),lines[2].indexOf(':'));assert.ok(lines[2].endsWith(file));
 assert.equal(require('../FlywayOSSInstaller/task.json').author,'Abner Pitinga');
 assert.equal(require('../FlywayOSSExecute/task.json').author,'Abner Pitinga');
});

test('shared diagnostics neutralize logging markers but functional path values round-trip',()=>{
 const {spawnSync}=require('node:child_process'),path=require('node:path');
 const input='path##vso[task.setvariable variable=x;]changed\r\n##[error]line\u0000';
 const run=spawnSync(process.execPath,['-e','require('+JSON.stringify(path.resolve(__dirname,'../shared/runtime.cjs'))+').taskFail(new Error(process.argv[1]))',input.replace('\u0000','\u0001')],{encoding:'utf8'});
 assert.equal(run.status,1);
 assert.equal((run.stderr.match(/##vso\[/g)||[]).length,1);
 assert.doesNotMatch(run.stderr,/##\[error\]|##vso\[task.setvariable/);
 assert.doesNotMatch(r.versionBanner([['Flyway Path',input]]),/##vso\[|##\[error\]/);
 const value='path##folder;100%';
 assert.equal(r.escapeLogging(value),'path##folder%3B100%AZP25');
});
