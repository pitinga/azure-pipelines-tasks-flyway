# Database Migration Tasks for Flyway OSS

Secure database migration, execution and auditing for Azure Pipelines, designed exclusively for the **Open Source Software (OSS) distribution of Flyway**. An independent, non-official extension maintained by Pitinga.

## Three Node.js 24 tasks

| Task | Purpose |
| --- | --- |
| Flyway OSS - Installer (`FlywayOSSInstaller@0`) | Install verified OSS releases with SHA-256, cache integrity and concurrent-install protection. |
| Flyway OSS - Execute (`FlywayOSSExecute@0`) | Run native Flyway OSS commands with secure configuration and safe report handling. |
| Flyway OSS - Audit (`FlywayOSSAudit@0`) | Inspect migration history, validate applied migrations, publish sanitized JSON/Markdown and enforce quality gates. |

```yaml
- task: FlywayOSSInstaller@0
  inputs:
    flywayVersion: '13.11.1'
- task: FlywayOSSAudit@0
  inputs:
    failOnInvalid: true
    failOnPending: false
- task: FlywayOSSExecute@0
  inputs:
    command: migrate
- task: FlywayOSSAudit@0
  inputs:
    failOnPending: true
```

## Security and requirements

- Azure Pipelines Agent 4.265.1+ with Node.js 24.
- Flyway OSS 11.9.0 or later; official distribution downloaded at runtime, not bundled.
- SHA-256 verification, verified cache, installation locks and archive validation.
- Secure Files or secret variables for database credentials. Never pass credentials as CLI arguments.
- Clean requires explicit opt-in. Audit invokes only info and validate; use trusted configuration and a read-only database identity where possible, as callbacks may execute code.
- Audits generate per-run sanitized reports and output variables; pending migrations can be permitted before deployment and blocked afterward.
- Version 1.3.0 introduces new task identifiers and GUIDs. Existing pipeline definitions using previous identifiers must be migrated to the three names above.

[User guide and source code](https://github.com/pitinga/azure-pipelines-tasks-flyway) · [Issues](https://github.com/pitinga/azure-pipelines-tasks-flyway/issues)

MIT-licensed extension. Flyway OSS is a separate project; this extension is not an official Flyway product.
