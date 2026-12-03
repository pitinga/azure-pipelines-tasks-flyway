'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
test('task input documentation exactly matches manifest names, types, required flags and defaults',()=>{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'vss-extension.json'),'utf8'));
 const main=fs.readFileSync(path.join(root,'README.md'),'utf8').replace(/\r\n/g,'\n');
 for(const c of manifest.contributions.filter(c=>c.type==='ms.vss-distributed-task.task')){
  const name=c.properties.name;
  const task=JSON.parse(fs.readFileSync(path.join(root,name,'task.json'),'utf8'));
  const doc=fs.readFileSync(path.join(root,name,'README.md'),'utf8').replace(/\r\n/g,'\n');
  const section=doc.split('## All inputs\n')[1].split('\n## ')[0];
  const rows=section.split('\n').filter(l=>l.startsWith('| '+String.fromCharCode(96)));
  assert.equal(rows.length,task.inputs.length,name+' input count');
  for(const input of task.inputs){
   const q=String.fromCharCode(96);
   const value=input.defaultValue===undefined||input.defaultValue===''?"''":String(input.defaultValue);
   const prefix='| '+q+input.name+q+' | '+q+input.type+q+' | '+(input.required?'Yes':'No')+' | '+q+value+q+' | ';
   assert.equal(rows.filter(row=>row.startsWith(prefix)).length,1,name+': '+input.name);
  }
  for(const o of task.outputVariables||[])assert.ok(doc.includes('| '+String.fromCharCode(96)+o.name+String.fromCharCode(96)+' |'),o.name);
  assert.ok(main.includes('('+name+'/README.md'),name+' reference missing');
 }
 assert.ok(main.includes("flywayVersion: 'latest'"));
 assert.ok(main.includes("configFile: '$(Build.SourcesDirectory)/flyway.conf'"));
});

test('main README contains the consolidated user guide and legacy link is a redirect',()=>{
 const main=fs.readFileSync(path.join(root,'README.md'),'utf8').replace(/\r\n/g,'\n');
 const legacy=fs.readFileSync(path.join(root,'docs/USO-DA-EXTENSAO.md'),'utf8');
 for(const heading of ['Requirements and execution flow','Install Flyway OSS','Configuration examples','Task input reference','Supported commands','Migration audit','JDBC connection examples','Troubleshooting','Security and limitations','Upgrade to 1.3.0'])assert.ok(main.includes('## '+heading+'\n'),heading);
 for(const snippet of ['DownloadSecureFile@1','$(flywaySecure.secureFilePath)','flyway.toml','PublishPipelineArtifact@1','FLYWAY_LOCATIONS','jdbc:sqlserver:','jdbc:postgresql:','jdbc:mysql:'])assert.ok(main.includes(snippet),snippet);
 assert.match(legacy,/\]\(\.\.\/README\.md\)/);
 assert.ok(legacy.length<600,'legacy guide must not duplicate the main README');
});
