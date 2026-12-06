# Release history

## 1.3.5

- Share diagnostic sanitization and bounded streaming relay across Execute, Audit and Installer, including extraction output and version checks.
- Preserve functional Azure command path payloads while neutralizing untrusted diagnostic text.

- Neutralize Azure Pipelines command markers in Execute diagnostics and native output, without changing native report files.
- Reject operational validation errors independently of the Audit migration policy.
- Preserve task IDs, Major @0, and Node 24.

## 1.3.4

- Complete English runtime diagnostics and strengthen language regression checks.
- Remove the obsolete duplicate guide; the main README remains the complete user guide.
- Preserve task GUIDs, input names, defaults and Major @0.

## 1.3.3

- Add the publisher extension catalog and links to independent companion tools. Documentation-only extension update; task versions and behavior are unchanged.

## 1.3.2

- Standardize task labels, help, logs, diagnostics, examples and contributor documentation in US English.
- Preserve task IDs, input names, defaults, output keys and runtime behavior.

## 1.3.1

- Adopt the approved navy, teal and white icon for the extension and all three tasks, consistent with the Pitinga Azure Pipelines task family.
- Increment task patch versions to distribute the updated icons; no execution, input or identity changes.

## 1.3.0

- New extension name and approved purple/red migration icon.
- Three new task GUIDs and identifiers: FlywayOSSInstaller@0, FlywayOSSExecute@0, FlywayOSSAudit@0.
- Audit with JSON/Markdown, summary, outputs and deployment gates.
- Updated documentation, examples, version governance and package validation.
- Preserved publisher, extension ID and MIT attribution. Prior pipeline task names require migration.

[Previous releases](https://github.com/pitinga/azure-pipelines-tasks-flyway/releases).
