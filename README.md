# Flyway Tasks para Azure DevOps — v1.2.3

Extensão independente para Azure DevOps Pipelines. O código executável atual foi reimplementado em JavaScript/Node24, tomando como ponto de partida o projeto MIT de Mathieu Filotto. O código TypeScript legado foi removido; a atribuição original é preservada na licença.

> **Leia o [Guia completo do usuário](docs/USO-DA-EXTENSAO.md):** documentação de todos os parâmetros, exemplos JDBC, senhas, Secure Files, versionamento e troubleshooting.

## Tarefas

- `FlywayInstaller@1`: instala Flyway Redgate ou Community (Community usa Maven antes de 11.9.0 e GitHub Releases a partir de 11.9.0). **`flywayVersion: latest`** é o padrão e busca o último release estável ao executar o job. Para PRD, **fixe a versão**.
- `FlywayCLI@1`: comandos `validate` (padrão), `info`, `migrate`, `baseline`, `repair` e `clean` (bloqueado por padrão). `workingDirectory` e `configFile` são opcionais. Sem eles, Flyway pode descobrir `flyway.conf`/`flyway.toml` automaticamente.

## Duas maneiras de usar a configuração

### Opção 1: descoberta automática (ambos os parâmetros opcionais)

Se `flyway.conf` ou `flyway.toml` estiver no diretório padrão de execução do pipeline, basta:

```yaml
steps:
- task: FlywayInstaller@1
  inputs:
    flywayVersion: '13.11.1'
- task: FlywayCLI@1
  inputs:
    command: 'validate'
```

Configure a pasta dos scripts SQL em `flyway.locations=filesystem:database/sql` (CONF)
ou em `[flyway] locations = ["filesystem:database/sql"]` (TOML).
Evite colocar senhas no arquivo versionado: use uma variável secreta (`password: '$(DbPassword)'`)
ou um Secure File. Sem `workingDirectory`, não há override de `FLYWAY_LOCATIONS`.

### Opção 2: Secure File no Azure DevOps

## Conexão segura com banco — método Secure File

1. Crie, fora do repositório, um arquivo `flyway-qas.conf` com o endereço do banco, usuário e senha.
2. Faça upload em **Pipelines → Library → Secure files**, autorizando explicitamente o pipeline.
3. Use `DownloadSecureFile@1` para obter o arquivo e repassar seu caminho em `configFile`.

Exemplo do arquivo (a senha abaixo é apenas ilustrativa — a real fica **somente** no Secure File):

```properties
flyway.url=jdbc:sqlserver://sql-qas.exemplo.local:1433;databaseName=MinhaBase;encrypt=true;trustServerCertificate=false
flyway.user=usuario_deploy
flyway.password=SENHA_REAL_SOMENTE_NO_SECURE_FILE
```

```yaml
steps:
- task: DownloadSecureFile@1
  name: flywaySecure
  inputs:
    secureFile: 'flyway-qas.conf'
- task: FlywayInstaller@1
  inputs:
    flywayVersion: '13.11.1' # PRD: versão fixa; omitido = latest
    edition: 'community' # Download oficial GitHub Releases
- task: FlywayCLI@1
  inputs:
    command: 'validate'
    # workingDirectory omitido: scripts em flyway.locations dentro do Secure File
    configFile: '$(flywaySecure.secureFilePath)'
```

O parâmetro `configFile` é necessário para Secure Files porque o Azure DevOps baixa o arquivo numa pasta temporária; o Flyway não o descobriria automaticamente. Se preferir, `workingDirectory` continua disponível para apontar explicitamente para uma pasta SQL (o que define `FLYWAY_LOCATIONS` e sobrepõe os locations do arquivo). O campo `workingDirectory` não deve ser confundido com `flyway.locations`.

Depois de instalar ou reutilizar o Flyway do cache, `FlywayInstaller@1` executa **`flyway -v` no diretório padrão do pipeline**, exibe a versão efetiva e falha se o teste retornar erro.

O Secure File é removido automaticamente ao finalizar o job pela task Microsoft. O `configFile` é passado ao processo Flyway por `FLYWAY_CONFIG_FILES`, não impresso no log nem lido pela própria task. Alternativamente, use `url`, `user` e `password` com variável secreta. **Não versione arquivos com credenciais.**

## Testes e VSIX

Requer **Node.js >=24** para desenvolvimento/build local e **Azure Pipelines Agent >=4.265.1**, usando exclusivamente o executor `Node24`. Os workflows do GitHub Actions utilizam Actions v7 com Node 24.

```powershell
npm run test
npm run build
npm run package
```

O manifesto utiliza o publisher `pitinga`. O pacote gerado no GitHub Releases é um pré-lançamento técnico; a publicação no Visual Studio Marketplace requer credenciais/permissões do publisher. A nova extensão possui IDs de task próprios e **não substitui automaticamente** a extensão antiga `mfilotto`. Teste a instalação e migrations em ambiente DEV/QAS antes de PRD.

## Exemplos

- [Pipeline com descoberta automática de flyway.conf/toml](examples/azure-pipelines-auto-config.yml)
- [Pipeline usando Secure File](examples/azure-pipelines-secure-file.yml)
- [Pipeline usando variável secreta](examples/azure-pipelines-variables.yml)
- [Arquivo flyway.conf de exemplo](examples/flyway.conf.example)
- [Arquivo flyway.toml de exemplo](examples/flyway.toml.example)
- [Guia completo: todos os inputs e solução de problemas](docs/USO-DA-EXTENSAO.md)

## Versionamento e GitHub Releases

O GitHub Release e independente do Marketplace: `github-release.yml` exige CI aprovado, usa o VSIX validado e cria tag imutavel `vX.Y.Z` e release publica. O Marketplace sera tratado separadamente; tags e releases historicas nao sao modificadas.

A workflow de build publica o artifact GitHub Actions com nome variável de acordo com a versão do manifesto, evitando pré-releases antigas contendo pacotes de versões novas. GitHub Releases podem ser publicas mesmo sem disponibilidade no Marketplace.

## Branch principal

A branch principal do projeto é `main`. Novos pull requests, builds de validação e o fluxo de publicação no Marketplace utilizam `main`. As tags de versões anteriores permanecem imutáveis, incluindo `v1.2.2`.

### Integridade do pacote 1.2.3

O VSIX inclui explicitamente o arquivo `LICENSE` (MIT, incluindo a atribuição ao projeto de Mathieu Filotto) e o CI verifica os bytes da licença empacotada. A versão 1.2.3 é uma preparação técnica e **não foi enviada ao Marketplace**; a extensão 1.2.2 continua `Unpublished & Locked` até decisão da Microsoft.

## GitHub Releases padronizadas

O workflow `.github/workflows/github-release.yml` e independente do Marketplace. Apos CI aprovado na `main`, valida o SHA, a identidade e a licenca do VSIX e publica uma GitHub Release publica (nem draft nem pre-release), com tag `vX.Y.Z` imutavel e VSIX anexado. Reexecucoes preservam releases existentes. O fluxo de Marketplace permanece manual, separado. Historico anterior preservado.

## 1.2.5 — instalação e CLI

Lock exclusivo por versão, SO, arquitetura e edição; timeout de 15 minutos, recuperação manual de lock órfão via owner.json. O cache registra SHA-256 do pacote e de todos os arquivos (incluindo JARs/JRE); cache legado ou alterado é reinstalado. SHA-256 explícito ou digest oficial do GitHub/sidecar Maven quando disponível; sem digest oficial, exige sha256 explícito e confiável; caches sem verificação são reinstalados. Windows extrai ZIP pela API .NET. CI real em Linux, Windows e macOS. FlywayCLI aceita campos nativos opcionais (outputType, outputFile, locations, schemas, target, baselineOnMigrate, outOfOrder etc.); campos vazios não alteram defaults. commandOptions aceita flags no formato -nome=valor, não comandos adicionais ou credenciais. clean e undo exigem opt-in. outputFile explícito não sobrescreve arquivos por padrão (overwrite=true permite substituir arquivo regular independente) e é publicado atomicamente; não controla arquivos gerados implicitamente por configuração externa. Banner sem credenciais.

### Trusted Publishing

Configure a confiança OIDC do GitHub no publisher/extension Marketplace com environment marketplace-production, e execute o workflow manual publish-marketplace.yml em modo oidc-probe antes da autorização de publish-oidc. A publicação usa exclusivamente OIDC; publish-oidc é o modo padrão e oidc-probe é diagnóstico. O VSIX publicado é o mesmo da GitHub Release aprovada, validado por SHA-256 e proveniência do CI. Não recria tags/releases. O probe não comprova permissão de escrita.


### Verificação SHA-256 da edição Redgate

A edição Redgate permanece como padrão. A documentação oficial do fornecedor anuncia MD5 e SHA-1; caso o endpoint SHA-256 não exista para a distribuição escolhida, informe `sha256` obtido de uma fonte independente confiável. Não calcule o valor esperado a partir do mesmo arquivo não verificado, nem substitua SHA-256 por SHA-1/MD5. O CI exige download real e verificado das duas edições. Para o smoke Redgate 13.11.1, configure, se necessário, as variáveis do repositório `FLYWAY_REDGATE_13_11_1_LINUX_X64_SHA256` e `FLYWAY_REDGATE_13_11_1_WINDOWS_X64_SHA256` com hashes confiáveis por plataforma. Sem digest oficial ou pin confiável, o CI falha intencionalmente.
