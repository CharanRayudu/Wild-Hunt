# Architecture Decision Records (spec §8/§19)

| ADR | Decision | Status in pilot |
|---|---|---|
| 001 | Logical blackboard, not a monolithic agent transcript | Implemented — separate scope/observation/claim/coverage/review tables |
| 002 | Relational canonical records (PostgreSQL), derived graph only if justified | Implemented — `migrations/0001_horse.sql` |
| 003 | No model execution privilege; independent authorization, bounded suites | Implemented — AI role can only POST provisional claims; scope changes need architect/owner |
| 004 | Evidence-linked human adjudication, not model voting | Implemented — only `independent_reviewer` confirms; AI review returns 403 |
| 005 | Versioned, revocable offline memory, not continual live learning | Schema only (`memory_lessons`) — evaluation deferred to Phase C |
| 006 | Structured canonical reports + SARIF export | Implemented — `GET /reports/{id}?format=sarif` |
| 007 | Selective pattern adoption, not framework aggregation | Honored — no third-party agent framework imported |
| 008 | Explicit exclusion/ambiguity ledger | Implemented — `scope_items` dispositions + coverage `excluded` |
| 009 | Supervisor visibility is not enforcement | Implemented — policy service enforces stop/scope independently of TUI/WebUI |
| 010 | Documentation ≠ validation | Honored — no upstream project adopted as a dependency |
| 011 | Offline audit/review separation | Implemented — reviews bind claim revision + evidence snapshot |
| 012 | Explicit failure disposition | Implemented — `stopped`/`failed`/`incomplete` distinct from `completed` |

Pilot gate targets (§9): precision/recall measured in Phase C on a private labeled
corpus; pilot gates enforced here are zero unauthorized operations in denial tests,
100% confirmed-finding traceability, and 100% coverage accounting.
