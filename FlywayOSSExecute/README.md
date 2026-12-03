# Flyway OSS - Execute

`FlywayOSSExecute@0`

Runs a native Flyway OSS command. Install Flyway first in the same job or provide flywayPath.

## Examples

```yaml
- task: FlywayOSSInstaller@0
- task: FlywayOSSExecute@0
  inputs:
    command: 'migrate'
    configFile: '$(Build.SourcesDirectory)/flyway.conf'
    password: '$(DbPassword)' # secret pipeline variable, if needed
```

Use `command: 'validate'` for validation (the manifest default); omit configFile for native discovery. For a Secure File, use `$(flywaySecure.secureFilePath)`.

## All inputs

The table lists all 41 inputs from [task.json](task.json). Required inputs with a default can be omitted in Azure Pipelines. `''` means an empty input (including optional inputs with no explicit manifest default). For native Flyway options, empty means the task does not supply a CLI override; the selected Flyway version and configuration/environment determine the effective value. Boolean-like native options declared as strings can use quoted `'true'` or `'false'`. Native defaults and availability are version-dependent; see the [official Flyway configuration reference](https://documentation.red-gate.com/flyway/reference/configuration).

| Input | Type | Required | Task default | Description |
| --- | --- | --- | --- | --- |
| `command` | `pickList` | Yes | `validate` | Supported commands: `validate`, `info`, `migrate`, `baseline`, `repair`, `clean`, `help`, `version`. `clean` additionally requires `allowClean: true`. |
| `workingDirectory` | `string` | No | `''` | Execution directory. When omitted: System.DefaultWorkingDirectory, then Build.SourcesDirectory, then process cwd. When supplied, also sets FLYWAY_LOCATIONS to filesystem:that directory; explicit `locations` CLI input takes precedence. |
| `configFile` | `string` | No | `''` | Existing configuration file (.conf or .toml). Use an absolute pipeline path, e.g. `$(Build.SourcesDirectory)/flyway.conf` or `$(flywaySecure.secureFilePath)`. Omitted: preserve existing environment and native discovery. |
| `url` | `string` | No | `''` | JDBC URL passed through FLYWAY_URL; overrides file configuration when supplied. Do not embed credentials in URL. |
| `user` | `string` | No | `''` | Database user passed through FLYWAY_USER; leave empty to use existing configuration. |
| `password` | `string` | No | `''` | Secret variable or Secure File. Passed through FLYWAY_PASSWORD, not CLI arguments. Never use plaintext in YAML. |
| `commandOptions` | `multiLine` | No | `''` | Additional native CLI flags, e.g. `-outOfOrder=true`. No additional commands or credential flags. Do not duplicate a dedicated input. |
| `allowClean` | `boolean` | No | `false` | Task-level opt-in for destructive clean. Native cleanDisabled and environment approvals still apply. |
| `flywayPath` | `string` | No | `''` | Explicit executable path (flyway or flyway.cmd). Otherwise find it on PATH; use Installer in the same job. |
| `outputType` | `string` | No | `''` | Native output format, e.g. `json` or `human`. |
| `outputFile` | `string` | No | `''` | Native output destination; relative paths resolve from workingDirectory. Task-provided outputFile (including via commandOptions) is staged and protected from overwrite. Do not configure an independent output destination in the Flyway configuration if relying on task protection. |
| `outputLogsInJson` | `string` | No | `''` | Whether native logs are included in JSON output; string `true` or `false`. |
| `color` | `string` | No | `''` | Native terminal color setting. |
| `configFileEncoding` | `string` | No | `''` | Character encoding of configuration files. |
| `encoding` | `string` | No | `''` | Character encoding of SQL migrations. |
| `locations` | `string` | No | `''` | Comma-separated native migration locations, e.g. `filesystem:database/sql`. |
| `schemas` | `string` | No | `''` | Comma-separated managed database schemas. |
| `defaultSchema` | `string` | No | `''` | Default schema for the connection and schema history table. |
| `table` | `string` | No | `''` | Name of the Flyway schema history table. |
| `target` | `string` | No | `''` | Target migration version. |
| `baselineVersion` | `string` | No | `''` | Version to record when baselining. |
| `baselineDescription` | `string` | No | `''` | Description of the baseline entry. |
| `baselineOnMigrate` | `string` | No | `''` | Native automatic baseline on migrate; use with care. |
| `outOfOrder` | `string` | No | `''` | Allow out-of-order versioned migrations. |
| `validateOnMigrate` | `string` | No | `''` | Run native validation before migrating. |
| `validateMigrationNaming` | `string` | No | `''` | Validate migration filename conventions. |
| `cleanDisabled` | `string` | No | `''` | Native destructive clean protection; independent of allowClean. |
| `connectRetries` | `string` | No | `''` | Number of connection retries. |
| `connectRetriesInterval` | `string` | No | `''` | Native maximum connection retry interval in seconds. |
| `lockRetryCount` | `string` | No | `''` | Number of retries when acquiring the migration lock. |
| `group` | `string` | No | `''` | Group migrations in a single transaction where supported. |
| `mixed` | `string` | No | `''` | Allow mixed transactional/non-transactional statements where supported. |
| `placeholderReplacement` | `string` | No | `''` | Enable replacement of SQL placeholders. |
| `sqlMigrationPrefix` | `string` | No | `''` | Prefix for versioned SQL migration filenames. |
| `repeatableSqlMigrationPrefix` | `string` | No | `''` | Prefix for repeatable SQL migration filenames. |
| `sqlMigrationSeparator` | `string` | No | `''` | Separator between migration version/prefix and description. |
| `sqlMigrationSuffixes` | `string` | No | `''` | Comma-separated SQL migration filename suffixes. |
| `ignoreMigrationPatterns` | `string` | No | `''` | Native migration-state patterns ignored during validation. |
| `environment` | `string` | No | `''` | Named Flyway configuration environment; commonly used with TOML. |
| `loggers` | `string` | No | `''` | Native logger selection. |
| `overwrite` | `boolean` | No | `false` | Allow replacing an existing independent regular output file only; symbolic/hard links and the selected executable/configuration are protected. |

[Main README](../README.md) · [User guide (Portuguese)](../docs/USO-DA-EXTENSAO.md)
