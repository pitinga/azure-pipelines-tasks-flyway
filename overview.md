# Flyway - Database Migration Tasks (v1.2.3)

**Duas tasks modernas (Node24):**
- `FlywayInstaller@1`: instala a última versão estável `latest` ou versão exata, exclusivamente na distribuição Flyway OSS, a partir da versão 11.9.0, e executa `flyway -v` no diretório padrão do pipeline para mostrar e verificar a versão.
- `FlywayCLI@1`: executa `validate`, `info`, `migrate`, `baseline`, `repair` e `clean` (bloqueado por padrão). `configFile` e `workingDirectory` são opcionais; sem eles, Flyway utiliza os arquivos/configurações padrão.

**Modo automático:** quando `flyway.conf` ou `flyway.toml` estiver na pasta padrão do pipeline, use apenas `FlywayCLI@1` com `command: validate` e sem `configFile` nem `workingDirectory`. Configure as migrations em `flyway.locations` e mantenha a senha numa variável secreta.

**Modo Secure File:** use `DownloadSecureFile@1` e forneça `$(flywaySecure.secureFilePath)` no campo `configFile` (arquivos `flyway.conf` / `flyway.toml`) ou utilize variáveis secretas para JDBC URL, usuário e senha. Não coloque segredos nos argumentos CLI.

```yaml
- task: DownloadSecureFile@1
  name: flywaySecure
  inputs:
    secureFile: 'flyway-qas.conf'
- task: FlywayInstaller@1
  inputs:
    flywayVersion: '13.11.1'
- task: FlywayCLI@1
  inputs:
    command: 'validate'
    # workingDirectory omitido; locations definidas no arquivo protegido
    configFile: '$(flywaySecure.secureFilePath)'
```

**Documentação de todos os parâmetros, exemplos e segurança:**
https://github.com/pitinga/azure-pipelines-tasks-flyway/blob/main/docs/USO-DA-EXTENSAO.md

Fixe a versão do Flyway em PRD para garantir releases reprodutíveis. Requer Azure Pipelines Agent >=4.265.1 (Node24).

## 1.2.5 — instalação e CLI

Lock exclusivo por versão, SO e arquitetura; timeout de 15 minutos, recuperação manual de lock órfão via owner.json. O cache registra SHA-256 do pacote e de todos os arquivos (incluindo JARs/JRE); cache legado ou alterado é reinstalado. SHA-256 explícito ou digest oficial do GitHub Releases quando disponível; sem digest oficial, exige sha256 explícito confiável; caches não verificados são rejeitados. Windows extrai ZIP pela API .NET. CI real em Linux e Windows; macOS temporariamente suspenso conforme política do projeto. FlywayCLI aceita campos nativos opcionais (outputType, outputFile, locations, schemas, target, baselineOnMigrate, outOfOrder etc.); campos vazios não alteram defaults. commandOptions aceita flags no formato -nome=valor, não comandos adicionais ou credenciais. clean exige opt-in. outputFile explícito não sobrescreve arquivos por padrão; overwrite=true permite substituir arquivo regular independente, nunca configuração ou executável. A publicação do relatório é atômica; não controla arquivos gerados implicitamente por configuração externa. Banner sem credenciais.

Esta extensão é independente, não oficial e licenciada sob MIT. O Flyway OSS é um projeto distinto, sob Apache-2.0, baixado diretamente do repositório oficial [flyway/flyway](https://github.com/flyway/flyway). A extensão não inclui a distribuição do Flyway. A versão 1.2.5 mantém `FlywayInstaller@1` e `FlywayCLI@1`; remova os antigos parâmetros `edition` e `allowUndo` dos pipelines, se presentes. A alteração incompatível foi autorizada pelo mantenedor como exceção pontual devido ao bloqueio da extensão. O executável externo, se informado em `flywayPath`, deve ser Flyway OSS.
