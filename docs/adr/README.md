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

## Phase 4.1 additions (2026-12-28, operational assurance closure)

| Requirement | Status | Independently tested | Evidence | Remaining limitation |
|---|---|---|---|---|
| Evidence integrity as publication requirement (P0) | Implemented | Yes | `evidence_publication_gate`: tampering vault bytes flips report to `blocked_withheld_findings`, published findings 0, withheld 1, SARIF results 0 | SARIF is only as complete as the withheld list is reviewed by a human |
| Production config + storage startup validation (P0) | Implemented | Yes | Live starts exit 2 with clear errors: no storage backend, and s3 backend without credentials; strong config serves | Reachability probe treats S3 404 as reachable (endpoint answered) |
| Complete vault recovery verification (P0) | Implemented | Yes | `horse-server verify-vault [engagement]`: recovered engagement verified 1/1 (exit 0); same tool correctly failed 22 legacy dev observations whose bytes lived in ephemeral test vaults | System-wide verification of the old dev DB will keep failing until those artifacts are re-captured or dispositioned |
| CI commit-specific + reproducible (P1) | Implemented | Yes | GitHub Actions run 52353813827 on `main` passed (backend 2m11s incl. S3 fixture + all 6 gates; webui passed); `ci.yml` requires push checkouts to equal `github.sha`, toolchain pinned 1.101.0, `cargo test --locked` | Run 52353564889 failed first because MinIO's Docker Hub repo no longer exists; fixture replaced, not skipped |
| Strict principal validation (P1) | Implemented | Yes | `strict_principal_validation`: unknown role is a config error; shared tokens across principals fail production validation | Token strength is length-only; entropy/rotation is the secret store's job |
| Real MinIO integration (P1) | Partially demonstrated | External S3 server | `s3_real_server_integration` passed locally and in CI (run 52353813827) against moto's S3 server: bucket create, SigV4 PUT/GET accepted | Actual MinIO is unobtainable: Docker Hub repo deleted (confirmed from GitHub runners too), binary distribution returns 410 (project archived). The adapter is verified against an independent S3 implementation, not MinIO itself |
| Hardened deployment runtime (P1) | Implemented | Yes | `docker compose up postgres horse-server` (built image): health OK, `docker inspect` shows User=horse, ReadonlyRootfs=true, CapDrop=[ALL] | Hardened profile still not exercised in CI (compose build time) |
| OpenTelemetry collector acceptance (P1) | Implemented | Yes | Fixed exporter (rt-tokio + blocking client; earlier batch thread panicked); mock OTLP receiver captured 670 bytes containing the `horse_startup` span | Capture fixture is a mock receiver, not a full collector; no trace querying asserted |
| Concurrent lifecycle/cancellation (P1) | Implemented | Yes | `concurrent_lifecycle_consistency`: 5 raced run-vs-stop iterations all end stopped, zero runs left running, zero auto-confirmed claims | Race is exercised at DB-operation speed; no long-running suite exists yet to race |
| Retention / scope expiration / recovery objectives (P2) | Implemented | Yes | Migration 0003 `expires_at`; expired inclusion denies authorization (gate test); `docs/operations/retention-and-recovery.md` (90-day retention proposal, RPO 24h, RTO 4h tied to the proven drill: 30 engagements restored, 1/1 artifacts verified) | RPO/RTO and retention periods are proposed pilot values awaiting owner approval; scheduled backup automation deferred |

Nothing in Phase 4.1 changes the Phase 5/6 deferrals.
