# Architecture Decision Records (spec §8/§19)

Status updated 2026-12-28 from implementation + test evidence (Phases 1–3 pass).

| ADR | Decision | Status |
|---|---|---|
| 001 | Logical blackboard, not a monolithic agent transcript | Implemented — separate scope/observation/claim/coverage/review tables |
| 002 | Relational canonical records (PostgreSQL), derived graph only if justified | Implemented — `migrations/0001_horse.sql`, `0002_integrity.sql` |
| 003 | No model execution privilege; independent authorization, bounded suites | Implemented — AI role can only POST provisional claims; scope changes need architect/owner; bearer principals derive role server-side (Phase 1, `auth.rs`) |
| 004 | Evidence-linked human adjudication, not model voting | Implemented — only `independent_reviewer` confirms; AI review returns 403; transactional review binds evidence snapshot (Phase 3) |
| 005 | Versioned, revocable offline memory, not continual live learning | Schema only (`memory_lessons`) — evaluation deferred (Phase 5 of review) |
| 006 | Structured canonical reports + SARIF export | Implemented — `GET /reports/{id}?format=sarif`; traceability computed by snapshot verification, not asserted |
| 007 | Selective pattern adoption, not framework aggregation | Honored — no third-party agent framework imported |
| 008 | Explicit exclusion/ambiguity ledger | Implemented — versioned `scope_items` (policy revision bumps transactionally), coverage `excluded` |
| 009 | Supervisor visibility is not enforcement | Implemented — policy service enforces stop/scope independently; stop + run cancellation transactional |
| 010 | Documentation ≠ validation | Honored — no upstream project adopted as a dependency |
| 011 | Offline audit/review separation | Implemented — reviews bind claim revision + hashed evidence snapshot; observations/reviews/scope/audit immutable at DB level |
| 012 | Explicit failure disposition | Implemented — `stopped`/`failed`/`incomplete` distinct from `completed` |

## Phase 1–3 implementation evidence (2026-12-28)

- **Phase 1 — Auth & scope:** `HORSE_PRINCIPALS_JSON` bearer principals; role spoofing via headers fails (unit tests in `auth.rs`); engagement membership via `engagement_members` + `check_access`; scope revisions increment atomically.
- **Phase 2 — Vault & blackboard:** artifacts persisted under `HORSE_VAULT_DIR/<engagement>/<digest>.bin`, SHA-256 verified on write/retrieval (`vault.rs`, `GET /observations/{id}/artifact` + `/redacted`); DB triggers make observations/scope/reviews/audit immutable and enforce same-engagement claim/coverage references.
- **Phase 3 — Transactions & verification:** review and stop are transactional; snapshots hash-bind claim revision → observation digests; report `traceable` is recomputed by `verify_snapshot` (tamper test in `services.rs`).
- **Tests:** 8 unit tests + `tests/integration_phases.rs` (DB-gated by `DATABASE_URL_TEST`) covering member access, scope revision growth, vault round-trip, immutability trigger, and computed traceability.

Pilot gate targets (§9): precision/recall measured in Phase C on a private labeled
corpus; pilot gates enforced here are zero unauthorized operations in denial tests,
100% confirmed-finding traceability, and 100% coverage accounting.
