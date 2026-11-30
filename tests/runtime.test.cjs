'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../shared/runtime.cjs');
test('versions reject traversal', () => {
  assert.equal(r.versionCheck('13.11.1'), '13.11.1');
  assert.throws(() => r.versionCheck('../x'));
});
test('Flyway URL and platforms', () => {
  assert.match(r.downloadUrl('13.11.1','redgate','linux','x64'), /^https:\/\/download.red-gate.com/);
  assert.equal(r.downloadUrl('13.10.3','community','linux','x64'),
    'https://github.com/flyway/flyway/releases/download/flyway-13.10.3/flyway-commandline-13.10.3-linux-x64.tar.gz');
  assert.equal(r.downloadUrl('11.9.0','community','linux','x64'),
    'https://github.com/flyway/flyway/releases/download/flyway-11.9.0/flyway-commandline-11.9.0-linux-x64.tar.gz');
  assert.equal(r.downloadUrl('11.8.2','community','linux','x64'),
    'https://repo1.maven.org/maven2/org/flywaydb/flyway-commandline/11.8.2/flyway-commandline-11.8.2-linux-x64.tar.gz');
  assert.equal(r.downloadUrl('13.10.3','community','win32','x64'),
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
});

test('native fields preserve omission, explicit false/zero, reject duplicate and credential options',()=>{
 const read=(n,d='')=>({outputType:'json',outOfOrder:'false',connectRetries:'0'}[n]??d);
 assert.deepEqual(r.nativeOptions(read),['-outputType=json','-outOfOrder=false','-connectRetries=0']);
 assert.throws(()=>r.nativeOptions((n,d='')=>({commandOptions:'-outputType=json',outputType:'json'}[n]??d)),/Duplicate/);
 assert.throws(()=>r.validateOptions(['clean']),/comandos adicionais/);
 assert.throws(()=>r.validateOptions(['-environments.prod.password=secret']),/Credenciais/);
 assert.throws(()=>r.commandAllowed('undo'),/bloqueado/);
 assert.equal(r.commandAllowed('undo',false,true),'undo');
});

test('official SHA-256 source validates asset digest and Maven/Redgate sidecar',async()=>{
 const {officialChecksum}=require('../FlywayInstaller/index.cjs');
 const version='13.11.1',url='https://github.com/flyway/flyway/releases/download/flyway-'+version+'/flyway-commandline-'+version+'-linux-x64.tar.gz',digest='a'.repeat(64);
 const asset={name:url.split('/').pop(),browser_download_url:url,digest:'sha256:'+digest};
 assert.equal(await officialChecksum(version,'community',url,async()=>JSON.stringify({assets:[asset]})),digest);
 await assert.rejects(officialChecksum(version,'community',url,async()=>JSON.stringify({assets:[{...asset,digest:'invalid'}]})),/Invalid official/);
 const redgate='https://download.red-gate.com/example.zip';
 assert.equal(await officialChecksum(version,'redgate',redgate,async(u,allowMissing)=>{assert.equal(u,redgate+'.sha256');assert.equal(allowMissing,true);return digest+'\n';}),digest);
 assert.equal(await officialChecksum(version,'redgate',redgate,async()=>null),null);
 await assert.rejects(officialChecksum(version,'redgate',redgate,async()=>'<html>invalid</html>'),/Invalid official/);
 assert.throws(()=>r.validateOptions(['-outputFile']),/exige/);
});
