# Flyway OSS - Audit

`FlywayOSSAudit@0`

Runs info and validate with sanitized JSON/Markdown reports and audit policy gates. Install Flyway first in the same job or provide flywayPath.

## Examples

```yaml
- task: FlywayOSSInstaller@0
- task: FlywayOSSAudit@0
  name: audit
  inputs:
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)' # secret pipeline variable, if needed
    failOnPending: true
```

Before deployment, omit failOnPending or set it to false. The audit forces JSON output, disables native outputFile, and uses `-ignoreMigrationPatterns=*:pending` for validation; the pending gate is separate. Avoid info filters and untrusted callbacks. Prefer a read-only DB identity where possible. This is not a database read-only enforcement boundary.

## All inputs

The table lists all 22 inputs from [task.json](task.json). Required inputs with a default can be omitted in Azure Pipelines. `''` means an empty input (including optional inputs with no explicit manifest default). For native Flyway options, empty means the task does not supply a CLI override; the selected Flyway version and configuration/environment determine the effective value. Boolean-like native options declared as strings can use quoted `'true'` or `'false'`. Native defaults and availability are version-dependent; see the [official Flyway configuration reference](https://documentation.red-gate.com/flyway/reference/configuration).

| Input | Type | Required | Task default | Description |
| --- | --- | --- | --- | --- |
| `workingDirectory` | `string` | No | `''` | Execution directory. When omitted: System.DefaultWorkingDirectory, then Build.SourcesDirectory, then process cwd. When supplied, also sets FLYWAY_LOCATIONS to filesystem:that directory; explicit `locations` CLI input takes precedence. |
| `configFile` | `string` | No | `''` | Existing configuration file (.conf or .toml). Use an absolute pipeline path, e.g. `$(Build.SourcesDirectory)/flyway.conf` or `$(flywaySecure.secureFilePath)`. Omitted: preserve existing environment and native discovery. |
| `url` | `string` | No | `''` | JDBC URL passed through FLYWAY_URL; overrides file configuration when supplied. Do not embed credentials in URL. |
| `user` | `string` | No | `''` | Database user passed through FLYWAY_USER; leave empty to use existing configuration. |
| `password` | `string` | No | `''` | Secret variable or Secure File. Passed through FLYWAY_PASSWORD, not CLI arguments. Never use plaintext in YAML. |
| `flywayPath` | `string` | No | `''` | Explicit executable path (flyway or flyway.cmd). Otherwise find it on PATH; use Installer in the same job. |
| `configFileEncoding` | `string` | No | `''` | Character encoding of configuration files. |
| `encoding` | `string` | No | `''` | Character encoding of SQL migrations. |
| `locations` | `string` | No | `''` | Comma-separated native migration locations, e.g. `filesystem:database/sql`. |
| `schemas` | `string` | No | `''` | Comma-separated managed database schemas. |
| `defaultSchema` | `string` | No | `''` | Default schema for the connection and schema history table. |
| `table` | `string` | No | `''` | Name of the Flyway schema history table. |
| `connectRetries` | `string` | No | `''` | Number of connection retries. |
| `connectRetriesInterval` | `string` | No | `''` | Native maximum connection retry interval in seconds. |
| `sqlMigrationPrefix` | `string` | No | `''` | Prefix for versioned SQL migration filenames. |
| `repeatableSqlMigrationPrefix` | `string` | No | `''` | Prefix for repeatable SQL migration filenames. |
| `sqlMigrationSeparator` | `string` | No | `''` | Separator between migration version/prefix and description. |
| `sqlMigrationSuffixes` | `string` | No | `''` | Comma-separated SQL migration filename suffixes. |
| `environment` | `string` | No | `''` | Named Flyway configuration environment; commonly used with TOML. |
| `failOnInvalid` | `boolean` | No | `true` | Fail audit if migration validation reports inconsistencies. Operational errors and failed/unknown states always fail. |
| `failOnPending` | `boolean` | No | `false` | Fail audit if pending or outdated repeatable migrations remain; useful after deployment. |
| `reportDirectory` | `string` | No | `''` | Parent directory for a new unique flyway-audit-* folder. Omitted: Build.ArtifactStagingDirectory, then Agent.TempDirectory, then OS temp. Existing reports are not overwritten. |

## Output variables

| Name | Description |
| --- | --- |
| `auditPassed` | true if the requested audit policy passed |
| `validationSuccessful` | Flyway validation result |
| `pendingCount` | Pending and outdated repeatable migrations |
| `failedCount` | Failed migrations |
| `invalidCount` | Number of validation issues |
| `reportDirectory` | Directory containing audit.json and audit.md |

Use a named task, e.g. `$(audit.pendingCount)`. Outputs and reports are emitted after the audit reaches its policy evaluation; operational errors may prevent their creation.

[Main README](../README.md) · [User guide (Portuguese)](../docs/USO-DA-EXTENSAO.md)
