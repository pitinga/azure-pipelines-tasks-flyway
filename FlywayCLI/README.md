# FlywayCLI@1 — documentação atual

A implementação utilizada na extensão está em [index.cjs](index.cjs). Os arquivos TypeScript legados, não utilizados no build Node 24, foram removidos. O histórico permanece disponível no Git.

Documentação de **todos os parâmetros**: [Guia completo Flyway](../docs/USO-DA-EXTENSAO.md).

## Sem arquivos ou diretórios explícitos

```yaml
- task: FlywayCLI@1
  inputs:
    command: validate
    password: '$(DbPassword)'
```

Flyway procura automaticamente `flyway.conf`/`flyway.toml` no diretório padrão do job. Configure `flyway.locations` no arquivo. Não versione senhas.

## Com Secure File

```yaml
- task: DownloadSecureFile@1
  name: flywaySecure
  inputs:
    secureFile: 'flyway-qas.conf'
- task: FlywayCLI@1
  inputs:
    command: validate
    configFile: '$(flywaySecure.secureFilePath)'
```

`workingDirectory` é opcional nos dois casos. Se preenchido, define a pasta de execução e sobrescreve a localização das migrações com `FLYWAY_LOCATIONS`, por compatibilidade.

## 1.2.4 — instalação e CLI

Lock exclusivo por versão, SO, arquitetura e edição; timeout de 15 minutos, recuperação manual de lock órfão via owner.json. O cache registra SHA-256 do pacote e de todos os arquivos (incluindo JARs/JRE); cache legado ou alterado é reinstalado. SHA-256 explícito ou digest oficial do GitHub/sidecar Maven quando disponível; sem digest oficial, aviso explícito e opção de fixar sha256. Windows extrai ZIP pela API .NET. CI real em Linux, Windows e macOS. FlywayCLI aceita campos nativos opcionais (outputType, outputFile, locations, schemas, target, baselineOnMigrate, outOfOrder etc.); campos vazios não alteram defaults. commandOptions aceita flags no formato -nome=valor, não comandos adicionais ou credenciais. clean e undo exigem opt-in. outputFile explícito não sobrescreve arquivos e é publicado atomicamente; não controla arquivos gerados implicitamente por configuração externa. Banner sem credenciais.
