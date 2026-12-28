# Phase 5A Design Specification: Governed Offline Evidence Analysis

## 1. Current architecture assessment (at d2b3bcf)
Phases 1-4.1 provide: Rust/Axum modular monolith, PostgreSQL blackboard
(engagements, scope, requirements, observations, claims, reviews, coverage,
runs, audit), digest-verified local/S3 evidence vault, server-side bearer
principals with least-privilege matrix, transactional audit/scope/review,
publication gate withholding non-verifying findings, backup/restore with
verify-vault, OTel OTLP tracing, hardened Docker, mandatory CI gates.
`memory_lessons` existed only as schema (ADR-005 deferred) and the Python
classifier was a standalone heuristic with no governed persistence,
evaluation, or supervision surface. That gap is Phase 5A.

## 2. Assumptions and deviations identified before implementation
- A1: The labeled corpus is synthetic owner-controlled fixtures. Results
  measure the fixture, not production accuracy. (Recorded in every result.)
- A2: The "model" in 5A is the existing deterministic offline classifier
  (marker heuristic), configurable and recorded. No external LLM is called;
  no accuracy improvement is claimed beyond measured fixture deltas.
- A3: Hermes evaluation is documentation-level (spec section 2). Adopt /
  adapt / reject per pattern; no dependency, no second runtime.
- A4: Retention period (90 days) and RPO 24h / RTO 4h remain proposed pilot
  values pending owner approval; automated retention enforcement deferred.
- Deviation D1 (rejected): any form of autonomous interaction with targets,
  executable testing workflows, or self-modifying procedures is outside
  5A. Analysis is read-only over previously collected evidence.

## 3. Design
```mermaid
flowchart LR
  OBS[(Observations<br/>authoritative)] --> AN[Offline analysis<br/>read-only, Python/Rust classifier]
  KN[(Approved knowledge<br/>provenance, version, revocation)] --> AN
  AN --> INT[Interpretations<br/>proposed only]
  INT --> REV{Human reviewer}
  REV -->|approve / reject| KN
  REV -->|adjudicate claims (existing)| FIND[Findings<br/>publication gate]
  OBS --> FIND
  EVAL[Evaluation fixtures<br/>dev/eval disjoint] --> AN
  AN --> MET[Metrics + experiment record]
  UI[TUI / WebUI supervision] --> KN
  UI --> INT
  UI --> MET
```

Concepts kept distinct (tables): `observations` authoritative evidence;
`reviews` human decisions; `interpretations` model output (status proposed);
`knowledge_items`/`knowledge_versions` approved persistent knowledge;
`analysis_runs` historical records; review procedures remain the existing
claim/review flow. Knowledge lifecycle: proposed -> approved -> (correct:
new version, back to proposed) -> revoked/expired. Retrieval serves only
approved, unexpired, same-engagement items within a character budget.

Untrusted evidence: summaries are neutralized (control chars stripped,
length capped) and labeled as data in every interpretation; instruction-like
content has no effect on state (integration-tested).

## 4. Implementation and migration plan (as executed)
1. Migration 0004: knowledge/analysis/interpretation tables + immutable
   version history. Migration 0005: evidence dispositions (legacy records).
2. `crates/horse-server/src/knowledge.rs` + API routes + permission matrix
   actions (propose/approve/revoke/run/read knowledge).
3. Evaluation package `evaluation/` (fixtures, evaluate.py, tests, results).
4. WebUI knowledge/analysis panels; TUI analysis visibility.
5. Residual 4.1: pilot profile gate, backup completeness manifests,
   verify-vault snapshot checks, legacy disposition command, report
   `assessment_status` (complete / incomplete_coverage / withheld_evidence).

## 5. Classification (after implementation, from test evidence)
See the ADR acceptance matrix update for the requirement-by-requirement
classification. Headline: knowledge governance, offline analysis, and the
evaluation harness are implemented and integration-tested; full-text
history search, automated retention enforcement, and any LLM-backed
analysis are deferred; the rejected Hermes patterns stay rejected.
