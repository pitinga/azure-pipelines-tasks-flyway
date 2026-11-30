# FlywayInstaller@1 — documentação atual

A implementação executada pela task encontra-se em [index.cjs](index.cjs). Os arquivos TypeScript legados, não utilizados no build Node 24, foram removidos. O histórico permanece disponível no Git.

A instalação usa `latest` (último release estável) por padrão ou permite uma versão fixa, por exemplo `13.11.1`. A instalação usa exclusivamente Flyway OSS 11.9.0 ou superior, pelo GitHub Releases oficial.

**Novo:** após download ou cache, a task executa `flyway -v` no diretório padrão do pipeline, imprime no log a versão instalada e falha caso o executável não funcione. Somente após sucesso adiciona o Flyway ao PATH dos próximos passos do mesmo job.

Veja o [Guia completo Flyway](../docs/USO-DA-EXTENSAO.md) para os demais parâmetros, downloads e exemplos de pipeline.

## 1.2.5 — instalação e CLI

Lock exclusivo por versão, SO e arquitetura; timeout de 15 minutos, recuperação manual de lock órfão via owner.json. O cache registra SHA-256 do pacote e de todos os arquivos (incluindo JARs/JRE); cache legado ou alterado é reinstalado. SHA-256 explícito ou digest oficial do GitHub Releases quando disponível; sem digest oficial, exige sha256 explícito confiável; caches não verificados são rejeitados. Windows extrai ZIP pela API .NET. CI real em Linux e Windows; macOS temporariamente suspenso conforme política do projeto. FlywayCLI aceita campos nativos opcionais (outputType, outputFile, locations, schemas, target, baselineOnMigrate, outOfOrder etc.); campos vazios não alteram defaults. commandOptions aceita flags no formato -nome=valor, não comandos adicionais ou credenciais. clean exige opt-in. outputFile explícito não sobrescreve arquivos por padrão; overwrite=true permite substituir arquivo regular independente, nunca configuração ou executável. A publicação do relatório é atômica; não controla arquivos gerados implicitamente por configuração externa. Banner sem credenciais.