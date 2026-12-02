'use strict';
const path = require('node:path');

function getInput(name, fallback = '') {
  const key = `INPUT_${name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
  return Object.hasOwn(process.env, key) ? process.env[key] : fallback;
}
// Optional filePath inputs may be blank or quoted-empty in pipeline templates.
function optionalPathInput(name) {
  let value = getInput(name, '').trim();
  if (value.length >= 2 &&
      ((value[0] === '"' && value.endsWith('"')) ||
       (value[0] === "'" && value.endsWith("'")))) {
    value = value.slice(1, -1).trim();
  }
  return value;
}
function requiredInput(name) {
  const value = getInput(name);
  if (!value || !value.trim()) throw new Error(`O parâmetro '${name}' é obrigatório.`);
  return value.trim();
}
function boolInput(name, fallback = false) {
  const value = getInput(name, String(fallback)).trim().toLowerCase();
  if (!['true', 'false'].includes(value)) throw new Error(`Parâmetro '${name}' deve ser true ou false.`);
  return value === 'true';
}
function escapeLogging(text) {
  return String(text).replace(/%/g, '%AZP25').replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A').replace(/\]/g, '%5D').replace(/;/g, '%3B');
}
function taskFail(err) {
  // Do not stringify nested errors, which could contain connection secrets.
  const message = err instanceof Error ? err.message : 'Falha inesperada na task';
  console.error(`##vso[task.logissue type=error]${escapeLogging(message)}`);
  console.log('##vso[task.complete result=Failed;]A task falhou');
  process.exitCode = 1;
}
function taskSuccess() {
  console.log('##vso[task.complete result=Succeeded;]Concluído');
}
function versionCheck(value) {
  if (!/^\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$/.test(value)) {
    throw new Error('A versão deve ter o formato 13.11.1 (sem caminhos ou URLs).');
  }
  return value;
}
function releaseVersion(payload) {
  if (!payload || typeof payload.tag_name !== 'string') throw new Error('Resposta de release do Flyway sem tag_name.');
  const matched = /^flyway-(\d+\.\d+\.\d+)$/.exec(payload.tag_name);
  if (!matched || payload.prerelease || payload.draft) throw new Error('Release mais recente inválida, beta ou sem versão estável.');
  return versionCheck(matched[1]);
}
function target(platform = process.platform, arch = process.arch) {
  const combinations = {
    'win32:x64': ['windows-x64.zip', '.cmd'],
    'linux:x64': ['linux-x64.tar.gz', ''],
    'darwin:x64': ['macosx-x64.tar.gz', ''],
    'darwin:arm64': ['macosx-arm64.tar.gz', '']
  };
  const found = combinations[`${platform}:${arch}`];
  if (!found) throw new Error(`Plataforma sem distribuição validada: ${platform}/${arch}`);
  return { archiveSuffix: found[0], executableSuffix: found[1], platform, arch };
}
function downloadUrl(version, platform = process.platform, arch = process.arch) {
  versionCheck(version);
  const [major,minor]=version.split('.').map(Number);
  if(major<11||(major===11&&minor<9))throw Error('Flyway OSS requires version 11.9.0 or newer (official GitHub Release).');
  const { archiveSuffix } = target(platform, arch);
  const filename = `flyway-commandline-${version}-${archiveSuffix}`;
  return `https://github.com/flyway/flyway/releases/download/flyway-${version}/${filename}`;
}
function parseOptions(source) {
  const args = [];
  let token = '';
  let quote = '';
  let started = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '\\' && quote && source[i + 1] === quote) {
      token += quote;
      i++;
    } else if (char === '"' || char === "'") {
      if (!quote) { quote = char; started = true; }
      else if (quote === char) quote = '';
      else token += char;
    } else if (/\s/.test(char) && !quote) {
      if (started) { args.push(token); token = ''; started = false; }
    } else {
      started = true;
      token += char;
    }
  }
  if (quote) throw new Error('Aspas não fechadas em commandOptions.');
  if (started) args.push(token);
  return args;
}
function validateOptions(options) {
  for (const value of options) {
    if (!/^--?[A-Za-z?][A-Za-z0-9_.?]*(?:=.*)?$/.test(value)) throw Error('commandOptions aceita somente flags nativas no formato -nome=valor (ou -X/-q); comandos adicionais são proibidos.');
    if(!value.includes('=')&&!['-X','-q','-h','-?','-v','--help','--version'].includes(value))throw Error('Parâmetro nativo exige -nome=valor.');
    const key=value.replace(/^--?/,'').split('=')[0].toLowerCase();
    if (/(?:^|\.)(?:password|url|user|username|licensekey|token|secret|clientsecret|accesskey|privatekey|accessToken|secretAccessKey|apiKey|keyPassword|clientPassword|sslPassword)(?:\.|$)/i.test(key)) throw Error('Credenciais devem ser informadas via variáveis de ambiente seguras ou Secure File, não em commandOptions.');
    if (process.platform === 'win32' && /[&|<>^%!\r\n]/.test(value)) throw Error('Caracteres de shell não permitidos em commandOptions no Windows.');
  }
  return options;
}
const nativeFields=["outputType","outputFile","outputLogsInJson","color","configFileEncoding","encoding","locations","schemas","defaultSchema","table","target","baselineVersion","baselineDescription","baselineOnMigrate","outOfOrder","validateOnMigrate","validateMigrationNaming","cleanDisabled","connectRetries","connectRetriesInterval","lockRetryCount","group","mixed","placeholderReplacement","sqlMigrationPrefix","repeatableSqlMigrationPrefix","sqlMigrationSeparator","sqlMigrationSuffixes","ignoreMigrationPatterns","environment","loggers"];
function nativeOptions(read=getInput){
 const args=validateOptions(parseOptions(read('commandOptions','')));
 for(const name of nativeFields){
  const value=read(name,'');
  if(value==='')continue;
  if(args.some(a=>a.replace(/^--?/,'').split('=')[0].replace(/^flyway\./i,'').toLowerCase()===name.toLowerCase()))throw Error('Duplicate Flyway option: '+name);
  args.push('-'+name+'='+value);
 }
 return validateOptions(args);
}
function parseFlywayVersion(stdout){
 return String(stdout||'').match(/^\s*Flyway[^\r\n]*?\b(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?)\b/im)?.[1]||'unknown';
}
function versionBanner(fields){
 const divider='='.repeat(78);
 const safe=value=>String(value).replace(/[\x00-\x1f\x7f]/g,c=>JSON.stringify(c).slice(1,-1));
 return [divider,...fields.map(([label,value])=>label.padEnd(21)+' : '+safe(value)),divider].join('\n');
}
function flywayLocation(directory) { return `filesystem:${path.resolve(directory)}`; }
function commandAllowed(command, allowClean = false) {
  const commands = ['migrate','validate','info','baseline','repair','clean','help','version'];
  if (!commands.includes(command)) throw new Error(`Comando Flyway não permitido: ${command}`);
  if (command === 'clean' && !allowClean) throw new Error('Comando clean bloqueado. Configure allowClean=true somente com aprovação de ambiente.');
  return command;
}
function findOnPath(name, envPath = process.env.PATH || '', platform = process.platform) {
  const fs = require('node:fs');
  for (const folder of envPath.split(path.delimiter)) {
    if (!folder) continue;
    const binary = path.join(folder, platform === 'win32' ? `${name}.cmd` : name);
    if (fs.existsSync(binary)) return binary;
  }
  return '';
}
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

module.exports = { invocation, getInput, optionalPathInput, requiredInput, boolInput, escapeLogging, taskFail, taskSuccess,
  versionCheck, releaseVersion, target, downloadUrl, parseOptions, validateOptions, flywayLocation,
  commandAllowed, findOnPath, nativeOptions, nativeFields, parseFlywayVersion, versionBanner };
