# HORSE Controlled-Pilot Release v0.1.0

Date: 2026-12-28 · Tag: `pilot-v0.1.0` · Status: **controlled pilot**
(see `docs/operations/pilot-qualification.md` for the qualified
configuration and explicit non-qualifying conditions).

## Contents
- Rust/Tokio/Axum assurance server (canonical PostgreSQL blackboard),
  Ratatui TUI, React/TypeScript WebUI, Python analysis boundary.
- Fail-closed server-side authentication, least-privilege authorization,
  versioned scope, transactional audit, independent human adjudication,
  publication gate on evidence integrity (local + S3-compatible vault).
- Governed offline analysis and knowledge (provenance, versions,
  transitions, approval/revocation), offline evaluation framework,
  consistency checker, backup/restore + recovery verification,
  OpenTelemetry OTLP tracing, hardened Docker deployment, mandatory
  local + CI acceptance gates.

## Verification at release
- 18 unit + 8 integration gates green locally and in CI.
- Browser supervision test (Edge) passes with screenshot evidence.
- Fresh isolated pilot database: consistency 0 violations.
- Reliability/quality measurements:
  `docs/operations/reliability-and-quality.md`.

## Architecture freeze
The foundational architecture is frozen at this release. Further work is
targeted correctness, operational qualification (separate backlog), and
supervised use — not new frameworks, memory systems, or infrastructure.
