# Flyway OSS - Installer

`FlywayOSSInstaller@0`

Installs the official Flyway OSS distribution, verifies SHA-256 and cache integrity, then adds the executable to PATH for the same job.

## Examples

```yaml
- task: FlywayOSSInstaller@0 # latest by default
```

```yaml
- task: FlywayOSSInstaller@0
  inputs:
    flywayVersion: 'latest'
```

For reproducible deployments, pin a verified version, e.g. `flywayVersion: '13.11.1'`. A failed latest lookup fails the task.

## All inputs

The table lists all 2 inputs from [task.json](task.json). Required inputs with a default can be omitted in Azure Pipelines. `''` means an empty input (including optional inputs with no explicit manifest default). For native Flyway options, empty means the task does not supply a CLI override; the selected Flyway version and configuration/environment determine the effective value. Boolean-like native options declared as strings can use quoted `'true'` or `'false'`. Native defaults and availability are version-dependent; see the [official Flyway configuration reference](https://documentation.red-gate.com/flyway/reference/configuration).

| Input | Type | Required | Task default | Description |
| --- | --- | --- | --- | --- |
| `flywayVersion` | `string` | Yes | `latest` | `latest` queries the official latest stable GitHub Release on each run; or specify an exact version (11.9.0 or newer). No silent fallback to an older release. |
| `sha256` | `string` | No | `''` | Optional trusted 64-character hexadecimal SHA-256 of the platform-specific archive. If omitted, official digest is required for a new download; cached installations are integrity-checked. |

## Pipeline variable

`FLYWAY_VERSION` contains the resolved version; the executable directory is prepended to PATH for subsequent tasks in the same job.

[Main README](../README.md) · [User guide (Portuguese)](../docs/USO-DA-EXTENSAO.md)
