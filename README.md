# HORSE — Human-on-the-Loop Black-Box Security Assurance Platform

Pilot implementation of **HORSE: Consolidated System Architecture and Design v1.0 (28 Dec 2026)**.
HORSE is an evidence-centric assurance platform for source-unavailable applications in
owner-controlled, isolated test environments — *not* unrestricted offensive orchestration.
AI proposes provisional claims; only an independent reviewer confirms findings.

## Stack (spec §11, Table 15 — followed exactly)

| Layer | Technology |
|---|---|
| Core services | **Rust + Tokio + Axum** (headless API-first modular monolith) |
| Data integrity | **PostgreSQL** (typed authority/disposition columns, JSONB only for extensions) |
| Evidence store | **S3-compatible MinIO** vault, artifacts keyed by SHA-256 digest |
| AI research boundary | **Python + Pydantic** (`services/analysis`) — read-only redacted evidence, provisional claims only |
| Interfaces | **Ratatui TUI** (`crates/horse-tui`), **React/TypeScript WebUI** (`webui/`), CLI — all on the same API |
| Observability | Tracing (OpenTelemetry-ready) + separate protected audit table |
| Deployment | **Docker Compose**; Kubernetes only after measured scale needs |

## Core invariants (§4.1)

- Observations are immutable and digest-linked; corrections reference superseded records.
- A claim can **never** become `confirmed` through an AI-only status change (ADR-003/004).
- Unknown / incomplete / excluded scope stays visible in the coverage ledger.
- Only the policy authority changes authorization; the blackboard is not a command queue.
- Every exported finding traces to requirement + original evidence + review decision.

## State machines (§14.1)

- Run: `authorized → running → completed | incomplete | failed | stopped` (stopped ≠ completed)
- Claim: `unreviewed → confirmed | rejected | inconclusive` (re-review = new revision)
- Coverage: `not_assessed → assessed | inconclusive | excluded`

## Quickstart

```bash
docker compose up -d postgres minio          # PostgreSQL :5433, MinIO :9000
export DATABASE_URL=postgres://horse:horse-pilot-only@127.0.0.1:5433/horse
cargo run -p horse-server -- serve --port 8000
curl http://127.0.0.1:8000/health
cargo run -p horse-tui                       # Ratatui supervisor console
cd webui && npm install && npm run dev       # React/TS oversight WebUI
```

Errors differentiate `denied` (403) / `invalid` (422) / `conflict` (409) /
`not_found` (404) / `unavailable` (503) per §14. Reports export as JSON and
**SARIF 2.1.0** (`GET /reports/{id}?format=sarif`) — SARIF is interchange, not proof.

## Layout

```
crates/horse-server   Rust/Axum API: policy authority, blackboard, evidence, review, reporting
crates/horse-tui      Ratatui practitioner TUI
services/analysis     Python/Pydantic provisional classifier (the only Python in the stack)
webui                 React/TypeScript oversight WebUI
migrations            PostgreSQL schema (ADR-002 relational canonical store)
docs/adr              Architecture decision records ADR-001…012
```

## Verification (this pilot)

- `cargo test --workspace` — state-machine gate tests (§9/§18)
- End-to-end against PostgreSQL: provisional claim → AI review attempt **denied 403** →
  independent review confirms → JSON/SARIF report with `traceable: true` →
  excluded-scope intake **denied 403** → supervisor stop confirmed as `stopped`.
