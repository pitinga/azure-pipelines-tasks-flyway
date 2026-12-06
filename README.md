# Database Migration Tasks for Flyway OSS

Independent MIT-licensed Azure Pipelines extension for the **Open Source Software (OSS) distribution of Flyway**. Three Node.js 24 tasks install, execute and audit database migrations in YAML pipelines and Classic Releases. Not an official Flyway extension.

| Task | Purpose | Input reference |
| --- | --- | --- |
| `FlywayOSSInstaller@0` | Install verified Flyway OSS releases and add the executable to PATH. | [All 2 inputs](FlywayOSSInstaller/README.md#all-inputs) |
| `FlywayOSSExecute@0` | Run native Flyway commands with secure configuration and protected report output. | [All 41 inputs](FlywayOSSExecute/README.md#all-inputs) |
| `FlywayOSSAudit@0` | Validate migration history, generate sanitized reports and apply quality gates. | [All 22 inputs and outputs](FlywayOSSAudit/README.md) |

## Contents

- [Requirements and execution flow](#requirements-and-execution-flow)
- [Install Flyway OSS](#install-flyway-oss)
- [Configuration examples](#configuration-examples)
- [Task input reference](#task-input-reference)
- [Supported commands](#supported-commands)
- [Migration audit](#migration-audit)
- [JDBC connection examples](#jdbc-connection-examples)
- [Troubleshooting](#troubleshooting)
- [Security and limitations](#security-and-limitations)
- [Upgrade to 1.3.0](#upgrade-to-130)
- [Development, provenance and publication](#development-provenance-and-publication)

## Requirements and execution flow

- Azure Pipelines agent 4.265.1 or newer with Node.js 24 task handler.
- Flyway OSS 11.9.0 or newer, downloaded from the official [Flyway project](https://github.com/flyway/flyway); the VSIX does not bundle Flyway.
- The agent needs network, DNS and firewall access to the target database and HTTPS access to the official release endpoints. For a private database, use an agent with suitable VNet connectivity or routing.
- Use the appropriate JDBC driver, a trusted TLS certificate and database permissions for the selected operation. The tasks do not create the database or establish network tunnels.

Within the **same job**, download a Secure File if needed, install Flyway, then run Execute or Audit. The installer adds its executable directory to PATH for subsequent steps.

## Install Flyway OSS

### Latest stable version (default)

```yaml
- task: FlywayOSSInstaller@0
```

Equivalent explicit configuration:

```yaml
- task: FlywayOSSInstaller@0
  inputs:
    flywayVersion: 'latest'
```

The installer queries `api.github.com/repos/flyway/flyway/releases/latest` on each run. It resolves the latest stable version, verifies its installation and reuses the cache when valid. A failed lookup fails the task; it does not silently fall back to an older version.

### Pin a version

```yaml
- task: FlywayOSSInstaller@0
  inputs:
    flywayVersion: '13.11.1'
```

This is an example of a fixed version, not a claim about the current latest release. Pin a tested version for reproducible production deployments. A new upstream release between runs can change behavior when using latest.

| Input | Task default | Behavior |
| --- | --- | --- |
| `flywayVersion` | `latest` | Latest stable release or an explicit version (11.9.0 or newer). |
| `sha256` | empty | Optional trusted 64-character hexadecimal checksum of the platform-specific archive. New downloads require an official digest or an explicitly supplied trusted checksum. |

The installer records the archive SHA-256, verifies the cached file inventory, protects concurrent installation and validates archives. Even on a cache hit, it runs `flyway -v` (Windows: `flyway.cmd -v`) from System.DefaultWorkingDirectory, falling back to Build.SourcesDirectory and then the process working directory. It shows the actual version and executable path. A failed verification stops the task before adding Flyway to PATH. The pipeline variable `FLYWAY_VERSION` contains the resolved version.

## Configuration examples

### A. Automatic configuration discovery

If a trusted flyway.conf or flyway.toml is in the default execution directory, both configFile and workingDirectory can be omitted.

```yaml
steps:
- task: FlywayOSSInstaller@0
- task: FlywayOSSExecute@0
  inputs:
    command: 'validate'
    password: '$(DbPassword)' # secret pipeline variable, if needed
```

Example flyway.conf (without a password):

```properties
flyway.url=jdbc:postgresql://db-qas.example.local:5432/my_database
flyway.user=deploy
flyway.locations=filesystem:database/sql
```

Example flyway.toml:

```toml
[flyway]
locations = ["filesystem:database/sql"]

[environments.default]
url = "jdbc:postgresql://db-qas.example.local:5432/my_database"
user = "deploy"
```

When workingDirectory is omitted, execution uses System.DefaultWorkingDirectory, then Build.SourcesDirectory, then the process working directory. Flyway applies its native configuration discovery rules (execution directory, user directory and installation, as applicable to the format/version). Omission does not overwrite existing FLYWAY_CONFIG_FILES or FLYWAY_LOCATIONS. The Flyway configuration determines where SQL migrations are located.

Do not commit passwords. Mark DbPassword as secret or use a Secure File.

[Complete automatic configuration example](examples/azure-pipelines-auto-config.yml).

### B. Explicit standard configuration file

```yaml
steps:
- task: FlywayOSSInstaller@0
  inputs:
    flywayVersion: 'latest'
- task: FlywayOSSExecute@0
  inputs:
    command: 'validate'
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)' # secret pipeline variable, if needed
```

Replace flyway.conf with flyway.toml for TOML configuration. Use migrate instead of validate only in an authorized deployment. The supplied configuration file must exist; unresolved pipeline macros and invalid paths fail the task.

[Complete explicit configuration example](examples/azure-pipelines-config-file.yml).

### C. Secure File

Create the configuration outside the repository, for example flyway-qas.conf:

```properties
flyway.url=jdbc:sqlserver://sql-qas.example.local:1433;databaseName=MyDatabase;encrypt=true;trustServerCertificate=false
flyway.user=deploy
flyway.password=REPLACE_ONLY_IN_SECURE_FILE
flyway.locations=filesystem:database/sql
```

1. Upload the file in Azure DevOps under **Pipelines → Library → Secure files**.
2. Restrict Pipeline permissions to authorized pipelines and users.
3. Download the file in the same job and pass the named task's secureFilePath output to configFile.

```yaml
steps:
- task: DownloadSecureFile@1
  name: flywaySecure
  inputs:
    secureFile: 'flyway-qas.conf'
- task: FlywayOSSInstaller@0
- task: FlywayOSSExecute@0
  inputs:
    command: 'validate'
    configFile: '$(flywaySecure.secureFilePath)'
```

Leave url, user and password empty if supplied by the Secure File. Omit workingDirectory to preserve the configured migration locations. Start with validate or info, and migrate only in an authorized deployment.

Modern TOML Secure Files are also supported:

```toml
[environments.default]
url = "jdbc:postgresql://pg-qas.example.local:5432/my_database"
user = "deploy"
password = "REPLACE_ONLY_IN_SECURE_FILE"
```

Do not mix legacy CONF and TOML formats in the same configuration; follow the selected Flyway version's native rules. Never commit real credentials or copy the Secure File to pipeline artifacts.

[Complete Secure File example](examples/azure-pipelines-secure-file.yml).

### D. Pipeline secret variables

Create and authorize a Variable Group (e.g. Flyway-QAS), containing DbJdbcUrl, DbUser and DbPassword (marked secret).

```yaml
variables:
- group: Flyway-QAS
steps:
- task: FlywayOSSInstaller@0
- task: FlywayOSSExecute@0
  inputs:
    command: 'validate'
    url: '$(DbJdbcUrl)'
    user: '$(DbUser)'
    password: '$(DbPassword)'
```

Use a trusted configuration file or the locations input to locate migration scripts. Do not pass credentials in commandOptions.

[Complete secret variables example](examples/azure-pipelines-variables.yml).

### Configuration precedence and working directory

Native CLI options take precedence over environment variables, which take precedence over file settings and native defaults. The task passes nonempty url, user and password via FLYWAY_URL, FLYWAY_USER and FLYWAY_PASSWORD; these override file settings under the native precedence rules.

When workingDirectory is explicitly supplied, the task runs there **and** sets FLYWAY_LOCATIONS to filesystem:that-directory. To retain locations configured in the file, omit workingDirectory. An explicit locations CLI input overrides FLYWAY_LOCATIONS.

The optional string inputs configFile, workingDirectory and flywayPath are empty by default instead of using Azure Pipelines' filePath type, which can substitute the checkout root when omitted. Empty values, whitespace and quoted-empty strings for these path inputs are treated as omission. Explicit invalid paths fail.

## Task input reference

All **65 inputs** are documented individually, with YAML names, types, required flags, task defaults, behavior and examples.

| Task | Reference |
| --- | --- |
| `FlywayOSSInstaller@0` | [All 2 inputs](FlywayOSSInstaller/README.md#all-inputs) |
| `FlywayOSSExecute@0` | [All 41 inputs](FlywayOSSExecute/README.md#all-inputs) |
| `FlywayOSSAudit@0` | [All 22 inputs and output variables](FlywayOSSAudit/README.md) |

An empty native input does not impose a default or overwrite the corresponding Flyway setting. The actual value is determined by the selected Flyway version, environment and configuration files. Consult the [Flyway OSS project](https://github.com/flyway/flyway) and the selected CLI version's help for native settings and availability.

Common Execute inputs:

| Input | Task default | Behavior |
| --- | --- | --- |
| `command` | `validate` | Native command; see below. |
| `configFile` | empty | Native discovery or explicitly supplied configuration. |
| `workingDirectory` | empty | Default execution directory; explicit value also sets migration locations. |
| `url`, `user`, `password` | empty | Existing configuration or supplied secure environment values. |
| `flywayPath` | empty | Find executable on PATH; otherwise use the specified path. |
| `commandOptions` | empty | Additional native flags, e.g. -outOfOrder=true. No credentials or extra commands; do not duplicate a dedicated input. |
| `allowClean` | `false` | Explicit opt-in for destructive clean. |
| `overwrite` | `false` | Task-managed outputFile does not replace existing reports by default. |

## Supported commands

| Command | Purpose |
| --- | --- |
| `validate` (default) | Check applied migration consistency and checksums. |
| `info` | List migration versions and states. |
| `migrate` | Apply pending migrations. |
| `baseline` | Establish baseline history for an existing database; use with care. |
| `repair` | Repair migration history metadata; does not recover lost SQL changes. |
| `clean` | Destructive removal of managed schema objects. Requires allowClean: true and native clean protection to permit it. |
| `help` | Display native command-line help. |
| `version` | Display native Flyway version. |

Execute supports native JSON output and outputFile. When outputFile is passed through a task input or commandOptions, report staging protects against unintended replacement; overwrite requires explicit opt-in and does not allow replacing the selected executable/configuration or linked files. Native output settings specified separately in a configuration are not covered by this task-managed staging.

## Migration audit

Audit runs only info and validate, with native JSON. It counts applied, pending (including outdated repeatables), failed, other and unknown migration states. Validation explicitly permits pending migrations; the separate pending gate enforces whether pending migrations are acceptable. Failed or unknown states and operational errors always fail the task. Execute neutralizes Azure logging-command delimiters and control characters in console diagnostics; native report files remain unchanged.

| Input | Task default | Behavior |
| --- | --- | --- |
| `failOnInvalid` | `true` | Fail when migration validation reports inconsistencies. |
| `failOnPending` | `false` | Fail when pending/outdated migrations remain. |
| `reportDirectory` | empty | Parent directory for unique audit folder; defaults to Build.ArtifactStagingDirectory, Agent.TempDirectory or OS temp, in that order. |

Audit shares the connection inputs and a subset of Execute's native configuration inputs. See its [complete input reference](FlywayOSSAudit/README.md).

### Pre- and post-deployment audit

```yaml
steps:
- task: FlywayOSSInstaller@0
- task: FlywayOSSAudit@0
  name: preAudit
  inputs:
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)'
- task: FlywayOSSExecute@0
  inputs:
    command: 'migrate'
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)'
- task: FlywayOSSAudit@0
  name: postAudit
  inputs:
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)'
    failOnPending: true
```

Each audit writes audit.json and audit.md into a unique subdirectory, never overwriting previous reports. Markdown is uploaded to the Azure Pipelines summary. Reports exclude raw database output, credentials and migration paths.

| Output | Meaning |
| --- | --- |
| `auditPassed` | Whether the selected audit policy passed. |
| `validationSuccessful` | Native validation result. |
| `pendingCount` | Pending and outdated repeatable migrations. |
| `failedCount` | Failed migrations. |
| `invalidCount` | Migration-level validation issues. |
| `reportDirectory` | Directory containing the two reports. |

Use a named task to consume outputs, e.g. `$(postAudit.pendingCount)`.

### Publish audit reports

Example for YAML pipelines using a Secure File downloaded earlier in the same job:

```yaml
- task: FlywayOSSAudit@0
  name: audit
  inputs:
    configFile: '$(flywaySecure.secureFilePath)'
    failOnPending: true
- task: PublishPipelineArtifact@1
  condition: and(succeededOrFailed(), ne(variables['audit.reportDirectory'], ''))
  inputs:
    targetPath: '$(audit.reportDirectory)'
    artifact: flyway-audit
```

A failed policy can still produce reports and outputs; operational failures before policy evaluation may prevent report creation. Do not configure info filters. Use trusted configuration and callbacks, and preferably a read-only database identity. Audit does not invoke migrate, clean or repair, but Flyway callbacks can execute custom code: Audit is not a database read-only enforcement boundary.

## JDBC connection examples

| Database | JDBC URL |
| --- | --- |
| PostgreSQL | `jdbc:postgresql://pg-qas.example.local:5432/my_database` |
| SQL Server | `jdbc:sqlserver://sql-qas.example.local:1433;databaseName=MyDatabase;encrypt=true;trustServerCertificate=false` |
| MySQL | `jdbc:mysql://mysql-qas.example.local:3306/my_database` |

Do not embed passwords in the JDBC URL. Configure appropriate JDBC drivers, certificates and database permissions. Do not disable TLS certificate validation in production.

## Troubleshooting

Execute logs whether configFile and workingDirectory were supplied or omitted, without printing configuration content or credentials. It also logs the execution directory and a banner with the actual executable version, executable path, Node.js version and agent version.

| Symptom | Check |
| --- | --- |
| Secure File download denied | Library upload, Pipeline permissions and the named task reference. |
| Configuration file inaccessible | File exists; DownloadSecureFile is in the same job; secureFilePath is resolved. |
| Flyway not found | Run Installer in the same job or supply flywayPath. |
| Latest lookup fails | HTTPS to api.github.com, proxy and rate limit; or pin a tested version. |
| HTTP 404 downloading Flyway | Check the OSS release and target platform availability. |
| SHA-256 unavailable or mismatch | Confirm the official archive digest or provide the correct trusted platform-specific checksum. |
| JDBC connection fails | Check DNS, firewall, VNet, port, login, driver and certificate. |
| Validate fails | Inspect applied migrations and history before considering repair. |
| Clean blocked | Intentional protection: check allowClean, native cleanDisabled and environment approvals. |
| Audit fails with pending migrations | Check pendingCount and whether failOnPending is intended at this stage. |

## Security and limitations

- Use trusted configuration files and approved migration scripts. Never commit credentials or supply credentials in commandOptions.
- Secure Files are managed and encrypted by Azure DevOps and removed from the agent at the end of the job, but the content is temporarily readable by Flyway. Restrict Library access, jobs and agents. Avoid debug logs that expose connection details.
- Clean is disabled at task level unless explicitly permitted; native cleanDisabled and deployment approvals remain independent protections.
- CLI options, configuration files, callbacks and database permissions must be controlled by trusted users.
- CI, integration tests and VSIX validation do not replace environment-specific connectivity, driver and migration validation on DEV/QAS/PRD.

## Upgrade to 1.3.0

Version 1.3.0 introduced new GUIDs and task identities starting at 0.1.0. Replace `FlywayInstaller@1` with `FlywayOSSInstaller@0` and `FlywayCLI@1` with `FlywayOSSExecute@0`. Update Classic Release task selections as well. Publisher and extension ID are unchanged. The previous task identities are not distributed in 1.3.0 or later.

## Examples and support

- [Automatic configuration](examples/azure-pipelines-auto-config.yml)
- [Explicit standard configuration](examples/azure-pipelines-config-file.yml)
- [Secure File](examples/azure-pipelines-secure-file.yml)
- [Secret variables](examples/azure-pipelines-variables.yml)
- [GitHub Releases](https://github.com/pitinga/azure-pipelines-tasks-flyway/releases)
- [Issue tracker](https://github.com/pitinga/azure-pipelines-tasks-flyway/issues)

## Development, provenance and publication

The current executable implementation was substantially reimplemented in JavaScript for Node.js 24, taking the MIT-licensed [Azure Pipelines Flyway Tasks project by Mathieu Filotto](https://github.com/mfilotto/azure-pipelines-tasks-flyway) as its historical starting point. The original copyright and license notice are retained in LICENSE. The extension is independently maintained and is not affiliated with the original author or the Flyway maintainers.

The original repository's default branch last recorded a commit on 13 February 2020; its task manifests declared the legacy Node handler. The need to replace Node.js 6 with a supported Azure Pipelines runtime motivated this work. See [Microsoft's guidance on Node.js runners for Azure Pipelines tasks](https://learn.microsoft.com/en-us/azure/devops/pipelines/agents/nodejs-runners?view=azure-devops). This is a repository observation, not a claim about the last Marketplace update or the behavior of every agent.

```powershell
npm test
npm run package:vsix
npm run verify:vsix
```

CI validates version governance, Node.js 24, security tests, real Flyway installation and H2 smoke tests, package integrity and locked TFX dependencies. The GitHub Release is independent of Marketplace publication. The manual Marketplace workflow uses Trusted Publishing (OIDC), validates the approved VSIX SHA-256 and CI provenance and does not rebuild it. No permanent PAT is required. A GitHub release does not imply Marketplace availability; check the Marketplace listing for the published version.

## Explore more extensions by pitinga

Other independent tools for Azure Pipelines:

| Category | Extension | Purpose | Links |
| --- | --- | --- | --- |
| Security | Trivy - Installer & Scanner | Scan container images and other supported targets. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.azure-pipelines-tasks-trivy) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-trivy) |
| Security | Grype - Installer & Scanner | Vulnerability scanning and Syft for SBOM workflows. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.azure-pipelines-tasks-grype) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-grype) |
| Security | Vulnerability Reports & Quality Gates | Consolidated reports, deduplication and fix-aware quality gates. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.pitinga-vulnerability-report-tasks) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-vulnerability-reports) |
| Source control | Azure Repos Git - Tasks | Automate Azure Repos Git operations in Azure Pipelines. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.azure-pipelines-tasks-git) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-git) |

Each extension can be installed and used independently.

[Complete extension catalog](https://github.com/pitinga/azure-pipelines-tasks-vulnerability-reports/blob/main/docs/EXTENSIONS.md) · [View all Marketplace extensions](https://marketplace.visualstudio.com/publishers/pitinga) · [GitHub projects](https://github.com/pitinga)

All three tasks neutralize untrusted logging markers in human-facing diagnostics, including extraction output and version banners. Functional Azure command payloads such as the actual report and executable paths retain their original values through the documented Azure command escaping; those values are never rewritten as diagnostic text.
