# Project Context: Database Migration Tasks for Flyway OSS

## Purpose and boundaries

This independent MIT-licensed Azure Pipelines extension installs Flyway Open Source Software, executes database migration commands, and audits migration state. It is not an implementation of a database migration engine and does not bundle Flyway. The extension is not an official Flyway distribution. Each task README and task.json document its public contract; the root README explains execution, JDBC configuration and migration audit policies.

## Architecture and source map

- FlywayOSSInstaller/index.cjs resolves the official release, verifies downloads, extracts and checks the installed binary, manages the executable path and cache. FlywayOSSInstaller/integrity.cjs handles SHA-256, installation inventory, exclusive locks, cached integrity markers and archive validation.
- FlywayOSSExecute/index.cjs validates the requested native command and options, invokes Flyway, handles secure configuration and report output. FlywayOSSAudit/index.cjs consumes native JSON results, validates migration history, summarizes policy findings and writes sanitized reports.
- shared/runtime.cjs centralizes input validation, Azure logging, platform detection, version parsing, native options, executable invocation and command restrictions. Task manifests are the source of truth for identifiers, inputs, GUIDs, handler and versions.
- tests/ includes CLI, audit, runtime, installer, integrity, manifest, security, documentation and real installation smoke tests. .github/workflows/build-vsix.yml runs the existing validation and packaging pipeline; .github/scripts/ controls release provenance and manual Marketplace publication.

## Deliberate design decisions

- Use the official Flyway OSS releases, not a proprietary distribution. Node24 and minimum Azure agent 4.265.1; preserve the current public task identifiers, task majors and GUIDs as declared in task.json.
- Download verification and cache integrity are essential. Do not compromise archive validation, locking, credential handling or safe paths to simplify installation. Native CLI options should preserve their documented semantics; destructive operations require explicit authorization and restrictions.
- Migration execution and audit are separate tasks. Audit findings and policy outcomes must reflect actual Flyway evidence, not invent migration state. Protect database credentials and sensitive report content.
- GitHub Release and Marketplace publishing are separate. The manually dispatched OIDC workflow publishes a validated release asset, without rebuilding it or using stored PATs. Preserve English-only project-authored text. Do not increment versions for CI-only changes.

## Review priorities

Inspect release resolution and artifact integrity, archive extraction safety, concurrent caching, platform-specific invocation, option parsing and injection, database credential leakage, command restrictions, destructive actions, migration report integrity, JSON parsing, error propagation, path safety, audit policy edge cases, cross-platform tests, compatibility, CI provenance and packaging. Distinguish live database behavior from static findings. Recommend regression cases rather than performing migrations or requesting credentials.

## How to interpret evidence

Read the current source, manifests, tests, README.md, AGENTS.md, CONTRIBUTING.md and workflow definitions. This file describes intended architecture, not proof of correctness. Verify actual versions and commands in their source files. Identify contradictions and disclose areas not inspected. Static inspection cannot establish live service behavior or successful test execution. The manual AI Project Review writes only docs/ai-reviews/latest.md; it is not a release or implementation gate.
