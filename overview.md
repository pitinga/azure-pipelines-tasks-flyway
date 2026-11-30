# Flyway - Database Migration Tasks (v1.2.3)

**Duas tasks modernas (Node24):**
- `FlywayInstaller@1`: instala a última versão estável `latest` ou versão exata, nas edições Redgate/Community, e executa `flyway -v` no diretório padrão do pipeline para mostrar e verificar a versão.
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

Lock exclusivo por versão, SO, arquitetura e edição; timeout de 15 minutos, recuperação manual de lock órfão via owner.json. O cache registra SHA-256 do pacote e de todos os arquivos (incluindo JARs/JRE); cache legado ou alterado é reinstalado. SHA-256 explícito ou digest oficial do GitHub/sidecar Maven quando disponível; sem digest oficial, exige sha256 explícito confiável; caches não verificados são rejeitados. Windows extrai ZIP pela API .NET. CI real em Linux, Windows e macOS. FlywayCLI aceita campos nativos opcionais (outputType, outputFile, locations, schemas, target, baselineOnMigrate, outOfOrder etc.); campos vazios não alteram defaults. commandOptions aceita flags no formato -nome=valor, não comandos adicionais ou credenciais. clean e undo exigem opt-in. outputFile explícito não sobrescreve arquivos por padrão; overwrite=true permite substituir arquivo regular independente, nunca configuração ou executável. A publicação do relatório é atômica; não controla arquivos gerados implicitamente por configuração externa. Banner sem credenciais.


### Verificação SHA-256 da edição Redgate

A edição Redgate permanece como padrão. A documentação oficial do fornecedor anuncia MD5 e SHA-1; caso o endpoint SHA-256 não exista para a distribuição escolhida, informe `sha256` obtido de uma fonte independente confiável. Não calcule o valor esperado a partir do mesmo arquivo não verificado, nem substitua SHA-256 por SHA-1/MD5. O CI exige download real e verificado das duas edições. Para o smoke Redgate 13.11.1, configure, se necessário, as variáveis do repositório `FLYWAY_REDGATE_13_11_1_LINUX_X64_SHA256` e `FLYWAY_REDGATE_13_11_1_WINDOWS_X64_SHA256` com hashes confiáveis por plataforma. Sem digest oficial ou pin confiável, o CI falha intencionalmente.
