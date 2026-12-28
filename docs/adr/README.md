# Architecture Decision Records (spec §8/§19)

Status key: **Implemented** = functionality in code · **Partially implemented** =
core in place, named gaps remain · **Independently tested** = exercised by a
mandatory integration/security test against real PostgreSQL (not only unit tests
or manual checks) · **Deferred** = not implemented, not claimed.
Updated 2026-12-28 after the Phases 1–3 closure pass.

## ADR acceptance matrix (closure, 2026-12-28)

| # | Requirement (HORSE v1.0) | Status | Independently tested | Evidence | Remaining limitation |
|---|---|---|---|---|---|
| 001 | Logical blackboard, separate semantics (§4) | Implemented | Yes | `phases_1_to_3_integration` | Derived graph view not built (not required) |
| 002 | Relational canonical store, PostgreSQL (ADR-002) | Implemented | Yes | Migrations 0001+0002 applied in integration tests | Phase 4 drill proven: dump restored to horse_restore, 17 engagements matched source; RPO/RTO values remain owner decisions |
| 003 | No model execution privilege; independent authorization (ADR-003) | Implemented | Yes | `security_controls_regression`: no/bad token → 403, spoofed role → 403, AI review → 403 | IdP/OIDC deferred; principals via env/file JSON with production validation (Phase 4) |
| — | Fail-closed authentication (closure priority) | Implemented | Yes | `auth::fail_closed_*` unit test; fail-closed router case in security regression | `/health` intentionally public; TLS terminated outside the service |
| — | Consistent engagement-level authorization (closure) | Implemented | Yes | All handlers authenticated + guarded; non-member report → 403; audit oversight-only; cross-engagement artifact → 404 | Oversight roles (architect/supervisor/reviewer) intentionally cross-engagement per Table 8 duties |
| 004 | Evidence-linked human adjudication (ADR-004) | Implemented | Yes | Reviewer confirms in both integration tests; AI cannot | Reviewer identity is a configured principal, not an enterprise IdP identity |
| — | Evidence integrity (§4/§13) | Implemented | Yes | Vault round-trip, tamper detection (unit), immutable-observation trigger (integration) | Retention/deletion policy not yet implemented |
| — | Storage abstraction (§11/Table 15) | Implemented | Mock-S3 only | `ArtifactStore` trait; local adapter + SigV4 S3 adapter (mock-S3 integration, RFC 4231 HMAC vector) | **Real MinIO/S3 endpoint not yet tested** (image pull blocked here); mock validates HTTP/SigV4/integrity logic only |
| 008 | Exclusion/ambiguity ledger, versioned scope (ADR-008) | Implemented | Yes | Scope revision increments asserted in integration test | Scope expiry dates not modeled |
| 009 | Supervisor visibility ≠ enforcement (ADR-009) | Implemented | Yes | Stop enforced by policy service in tests with no console involved | Console-outage drill not automated (Phase 4) |
| 011 | Offline audit/review separation (ADR-011) | Implemented | Yes | Reviews bind hashed snapshots; audit rows verified present in same transactions | Snapshot canonicalization is JSON-string based; formal canonical JSON deferred |
| — | Review-revision consistency (closure) | Implemented | Yes | Latest-review (LATERAL) selection; `verify_snapshot_revision` stale-revision unit test | Concurrent-review race not load-tested |
| — | Transactional audit records (closure) | Implemented | Yes | Audit-in-transaction for create/scope/member/stop/intake/claim/review/run start+end; scope audit count asserted | Denied attempts are audited only where historically implemented (set_scope, others at error layer) |
| 012 | Explicit failure disposition; cancellation integrity (ADR-012) | Implemented | Partially | Stop → automation denied (service + API tests); guarded final run transition | True mid-run concurrent stop race not simulated (run steps are short DB operations) |
| 006 | Structured reports + SARIF (ADR-006) | Implemented | Yes | Report + traceability in integration tests | SARIF result set asserted by count/shape, not schema-validated in CI |
| 005 | Versioned offline memory (ADR-005) | Deferred | No | Schema only (`memory_lessons`) | Phase 5 evaluation not started; no memory claim made |
| 007 | Selective adoption, no framework aggregation (ADR-007) | Implemented | n/a | No third-party agent framework in `Cargo.toml` | Re-audit on every dependency addition |
| 010 | Documentation ≠ validation (ADR-010) | Implemented | n/a | This matrix separates implemented vs tested | — |
| — | Observability (OpenTelemetry, Table 15) | Partially implemented | No | `tracing` structured logs | OTLP/HTTP exporter wired (opentelemetry 0.33) and startup-tested with endpoint set; no collector asserted in CI yet |
| — | TUI/WebUI supervision interfaces (§15) | Partially implemented | Build only | Ratatui + React clients compile/build | Full Table 19 views and accessibility tests deferred (Phase 6) |

## ADR list (original decisions)

| ADR | Decision |
|---|---|
| 001 | Logical blackboard, not a monolithic agent transcript |
| 002 | Relational canonical records (PostgreSQL), derived graph only if justified |
| 003 | No model execution privilege; independent authorization, bounded suites |
| 004 | Evidence-linked human adjudication, not model voting |
| 005 | Versioned, revocable offline memory, not continual live learning |
| 006 | Structured canonical reports + SARIF export |
| 007 | Selective pattern adoption, not framework aggregation |
| 008 | Explicit exclusion/ambiguity ledger |
| 009 | Supervisor visibility is not enforcement |
| 010 | Documentation ≠ validation |
| 011 | Offline audit/review separation |
| 012 | Explicit failure disposition |

## Acceptance gates (closure)

- `scripts/run-acceptance.ps1` / `.sh`: starts PostgreSQL, runs the full suite,
  and fails unless both mandatory gates (`phases_1_to_3_integration`,
  `security_controls_regression`) report `ok`.
- The DB-gated tests **fail** when `DATABASE_URL_TEST` is unset — verified:
  without it, `phases_1_to_3_integration` reports FAILED (0 passed).
  A skipped test is never a passed gate.
- Pilot targets (§9) unchanged: precision/recall evaluation on a private
  labeled corpus remains Phase C work and is not claimed here.

## Phase 4 additions (2026-12-28)

| Requirement | Status | Independently tested | Evidence | Remaining limitation |
|---|---|---|---|---|
| Production auth configuration | Implemented | Yes | `production_config_validation` unit tests; live `HORSE_ENV=production` start without principals exits 2; with strong principals it serves | Secret rotation depends on the deployment secret store |
| Least-privilege authorization matrix | Implemented | Yes | `permission_matrix_least_privilege`; AI coverage write -> 403 in security regression | Matrix is code-resident; policy-as-data deferred |
| Protected evidence publication | Implemented | Yes | Redacted report for AI audience + SARIF denial in security regression; artifact `no-store`/`nosniff` headers | Audience model is role-based; per-user publication grants deferred |
| S3-compatible storage | Implemented | Mock-S3 only | SigV4 adapter put/get/tamper-rejection against an in-process mock S3 | Real MinIO/S3 endpoint run still outstanding (image pull blocked in this environment) |
| Backup and restoration | Implemented | Yes | `scripts/backup.*` + `scripts/restore.*`; drill restored 17/17 engagements into a separate DB, then dropped it | Scheduling/retention automation deferred |
| OpenTelemetry observability | Partially implemented | Startup only | OTLP/HTTP exporter in `telemetry.rs`; server healthy with endpoint configured | No collector-side span assertion yet |
| Deployment hardening | Implemented | Build only | Dockerfile builds as non-root `horse`; compose `read_only`, `cap_drop: ALL`, `no-new-privileges`, resource limits | Hardened compose profile not yet exercised in CI |
| Mandatory CI acceptance | Implemented | Yes | GitHub Actions run 52348475879 on `main` passed: backend-acceptance (PostgreSQL service, all mandatory gates) + webui; note the repo's SHA-256 format requires the manual checkout step in `ci.yml` | Node 20 deprecation warning from setup-node action (informational) |
| Transactional consistency / cancellation (carry-forward) | Implemented | Yes | Re-review supersede assertions; in-flight run terminated as `stopped` | Concurrent mid-run stop race still not load-simulated |

Phase 5 (AI/memory evaluation) and Phase 6 (full supervision interfaces) remain
deferred and are not claimed.
