# FlywayInstaller@1 — documentação atual

A implementação executada pela task encontra-se em [index.cjs](index.cjs). Os arquivos TypeScript legados, não utilizados no build Node 24, foram removidos. O histórico permanece disponível no Git.

A instalação usa `latest` (último release estável) por padrão ou permite uma versão fixa, por exemplo `13.11.1`. Escolha a distribuição `redgate` ou `community`.

**Novo:** após download ou cache, a task executa `flyway -v` no diretório padrão do pipeline, imprime no log a versão instalada e falha caso o executável não funcione. Somente após sucesso adiciona o Flyway ao PATH dos próximos passos do mesmo job.

Veja o [Guia completo Flyway](../docs/USO-DA-EXTENSAO.md) para os demais parâmetros, downloads e exemplos de pipeline.

## 1.2.5 — instalação e CLI

Lock exclusivo por versão, SO, arquitetura e edição; timeout de 15 minutos, recuperação manual de lock órfão via owner.json. O cache registra SHA-256 do pacote e de todos os arquivos (incluindo JARs/JRE); cache legado ou alterado é reinstalado. SHA-256 explícito ou digest oficial do GitHub/sidecar Maven quando disponível; sem digest oficial, exige sha256 explícito confiável; caches não verificados são rejeitados. Windows extrai ZIP pela API .NET. CI real em Linux, Windows e macOS. FlywayCLI aceita campos nativos opcionais (outputType, outputFile, locations, schemas, target, baselineOnMigrate, outOfOrder etc.); campos vazios não alteram defaults. commandOptions aceita flags no formato -nome=valor, não comandos adicionais ou credenciais. clean e undo exigem opt-in. outputFile explícito não sobrescreve arquivos por padrão; overwrite=true permite substituir arquivo regular independente, nunca configuração ou executável. A publicação do relatório é atômica; não controla arquivos gerados implicitamente por configuração externa. Banner sem credenciais.


### Verificação SHA-256 da edição Redgate

A edição Redgate permanece como padrão. A documentação oficial do fornecedor anuncia MD5 e SHA-1; caso o endpoint SHA-256 não exista para a distribuição escolhida, informe `sha256` obtido de uma fonte independente confiável. Não calcule o valor esperado a partir do mesmo arquivo não verificado, nem substitua SHA-256 por SHA-1/MD5. O CI exige download real e verificado das duas edições. Para o smoke Redgate 13.11.1, configure, se necessário, as variáveis do repositório `FLYWAY_REDGATE_13_11_1_LINUX_X64_SHA256` e `FLYWAY_REDGATE_13_11_1_WINDOWS_X64_SHA256` com hashes confiáveis por plataforma. Sem digest oficial ou pin confiável, o CI falha intencionalmente.
