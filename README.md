# Database Migration Tasks for Flyway OSS

Independent MIT-licensed Azure Pipelines extension for the **Open Source Software (OSS) distribution of Flyway**. Three Node.js 24 tasks install, execute and audit database migrations in YAML pipelines and Classic Releases. Not an official Flyway extension.

| Task | Purpose |
| --- | --- |
| `FlywayOSSInstaller@0` | Install the official OSS distribution with SHA-256 verification, verified cache and concurrent-installation lock. |
| `FlywayOSSExecute@0` | Run native commands with secure configuration and protected report output. |
| `FlywayOSSAudit@0` | Run info and validate, produce sanitized reports and apply migration quality gates. |

## Quick start

### Latest stable version (default)

```yaml
steps:
- task: FlywayOSSInstaller@0
- task: FlywayOSSExecute@0
  inputs:
    command: 'validate'
```

Omitting installer inputs is equivalent to explicitly setting `flywayVersion: 'latest'`:

```yaml
- task: FlywayOSSInstaller@0
  inputs:
    flywayVersion: 'latest'
```

The installer resolves the latest stable release each run. Use a fixed version (e.g. `flywayVersion: '13.11.1'`) for reproducible deployments.

### Explicit standard configuration file

```yaml
steps:
- task: FlywayOSSInstaller@0
- task: FlywayOSSExecute@0
  inputs:
    command: 'migrate'
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)' # secret variable, if needed
```

Use `flyway.toml` instead when using TOML. Omit configFile for native discovery; omit workingDirectory to preserve configured migration locations. Never commit credentials. If using DownloadSecureFile@1, set `configFile: '$(flywaySecure.secureFilePath)'`.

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

## Task input reference

Every input, its type, required status, task default and behavior is documented separately:

| Task | Input reference |
| --- | --- |
| `FlywayOSSInstaller@0` | [All 2 inputs](FlywayOSSInstaller/README.md#all-inputs) |
| `FlywayOSSExecute@0` | [All 41 inputs](FlywayOSSExecute/README.md#all-inputs) |
| `FlywayOSSAudit@0` | [All 22 inputs and outputs](FlywayOSSAudit/README.md) |

Empty native inputs preserve the selected Flyway version's configuration, environment and native defaults; the tasks do not impose their own values for these inputs.

## Installation and execution

- Flyway OSS 11.9.0 or newer, downloaded from the official [Flyway project](https://github.com/flyway/flyway); no distribution bundled in VSIX.
- `flywayVersion: latest` resolves the latest stable version. Pin a version for reproducible deployments. The installer requires the official SHA-256 or an explicitly supplied trusted checksum and verifies the full cached installation.
- Native commands: validate (default), info, migrate, baseline, repair, clean, help and version. Clean requires explicit `allowClean: true` and remains subject to native protection.
- Optional workingDirectory and configFile, native CLI options and no-clobber outputFile handling.
- Node.js 24 task handler; Azure Pipelines agent >= 4.265.1.

## Migration audit

The audit invokes only `info` and `validate`, using native JSON. It reports applied, pending (including outdated repeatables), failed, other and unknown states. Validation explicitly allows pending migrations; `failOnPending: true` enforces the post-deployment gate. Invalid findings fail by default (`failOnInvalid: true`); failed or unknown states and operational failures always fail. No raw DB output, credentials or migration paths are included in the report. Each run writes audit.json and audit.md into a unique subdirectory under reportDirectory, Build.ArtifactStagingDirectory or Agent.TempDirectory (OS temp fallback). Markdown is uploaded as a pipeline summary.

Outputs: auditPassed, validationSuccessful, pendingCount, failedCount, invalidCount, reportDirectory. Use a named task and normal Azure Pipelines output-variable syntax. Audit does not invoke migrate, repair or clean; use trusted configuration, no info filters, and a read-only DB identity where possible. Flyway callbacks can execute custom code; the audit is not a database read-only enforcement boundary.

## Upgrade to 1.3.0

The three tasks have new GUIDs and begin at 0.1.0. Replace `FlywayInstaller@1` with `FlywayOSSInstaller@0` and `FlywayCLI@1` with `FlywayOSSExecute@0` in existing pipelines. Replace old tasks in Classic Release definitions as well. The extension publisher and ID remain unchanged. Old task identities are not distributed in 1.3.0; existing pipelines need explicit migration.

## Documentation and support

- [Complete user guide](docs/USO-DA-EXTENSAO.md)
- [Secure File example](examples/azure-pipelines-secure-file.yml)
- [Secret variables example](examples/azure-pipelines-variables.yml)
- [Automatic configuration](examples/azure-pipelines-auto-config.yml)
- [Explicit standard configuration file](examples/azure-pipelines-config-file.yml)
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
