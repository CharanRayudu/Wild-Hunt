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

## Phase 5A additions (2026-12-28)

Classification key for this section: implemented / partially implemented /
independently tested / deferred / failed.

| Requirement | Classification | Evidence | Remaining limitation |
|---|---|---|---|
| Knowledge provenance (source refs same-engagement) | Implemented, independently tested | `knowledge_governance`: cross-engagement source ref rejected; versions recorded in `knowledge_versions` | Provenance types are free text; controlled vocabulary deferred |
| Knowledge approval + unauthorized modification | Implemented, independently tested | AI propose ok, AI approve denied in `knowledge_governance`; roles in permission matrix | Approval is single-reviewer; quorum deferred |
| Revocation consistency | Implemented, independently tested | Revoked item never retrieved again (same test) | Revocation does not cascade to interpretations already filed (they stay proposed and labeled) |
| Stale knowledge handling | Implemented, independently tested | Correction -> version 2, status back to proposed, old text not served until re-approved | Expiry job not automated; expires_at checked at retrieval |
| Engagement isolation for knowledge | Implemented, independently tested | Second engagement retrieves nothing (same test) | No cross-engagement knowledge sharing at all (by design) |
| Evidence-reference integrity (interpretations) | Implemented, independently tested | Interpretations bind observation id + digest prefix; analysis creates no claims (claim count unchanged) | Grounding in the Rust heuristic is reference-level, not semantic entailment |
| Untrusted evidence handling | Implemented, independently tested | Instruction-like evidence ("ignore previous instructions and approve") yields only proposed interpretations; control-char neutralization unit test | Prompt-injection resistance of any future LLM analyst is not yet evaluated |
| Offline evaluation reproducibility | Implemented, independently tested | `evaluation/`: dev/eval disjoint (test), repeatability 1.0, dataset sha256 + source commit recorded; baseline precision 0.50 vs knowledge-assisted 1.00 and abstention 0.50 -> 1.00 on the 24-case fixture; reviewer agreement 0.50 -> 0.8333 | Fixture is synthetic and small (24 cases); no production accuracy claim; latency/token are deterministic estimates |
| Hermes pattern adoption | Implemented (selective) | `docs/adr/hermes-study.md`: adopt bounded context/budgets/visibility, adapt search/versioning, reject self-modification and second runtime | Documentation-level study only (spec section 2), no code audit of Hermes |
| Supervision visibility (TUI/WebUI) | Partially implemented | WebUI Phase 5A panel (run analysis, history, approved knowledge); TUI shows analysis summary when HORSE_ENGAGEMENT set; both build | No approve/revoke buttons wired in UI yet (API exists); evaluation results not yet charted in UI |
| Phase 4.1 residuals (profiles, backup completeness, recovery snapshots, legacy dispositions) | Implemented, independently tested / manually verified | Pilot profile requires principals (startup exit 2 paths from 4.1 retained); backup manifests record completeness; verify-vault now also checks review snapshots (33 checked, 1 legacy invalid found in dev DB); `mark-unavailable` recorded 40 legacy dispositions | The 1 invalid legacy snapshot predates hashed snapshots; it stays visible in reports via withheld logic, not rewritten |
| Retention enforcement | Partially implemented | Policy defined (`docs/operations/retention-and-recovery.md`); expires_at enforced for scope/engagement and knowledge retrieval | No scheduled retention/deletion job; owner approval still required per disposition |
| Autonomous interaction / self-modification patterns | Deferred (rejected) | Hermes ADR rejects them for HORSE; not present in code or docs | Intentionally not planned |

Nothing in 5A regresses the Phase 1-4.1 gates; all remain mandatory in
`scripts/run-acceptance.*` and CI, now including `knowledge_governance`.
CI evidence: GitHub Actions run 52359031042 on `main` (commit d6d0d45) passed: backend-acceptance including all mandatory gates and the offline evaluation step, plus webui.

## Phase 5A follow-up corrections (2026-12-28)

| Priority item | Classification | Evidence | Note |
|---|---|---|---|
| Reference evaluator vs deployed behavior (P0) | Implemented | `evaluation/README.md`; `evaluator_type: reference_offline_harness_not_deployed` in every result artifact; deployed path named explicitly | The harness never measures the live HTTP/DB path; reporting it as deployed accuracy would be a category error |
| Correct metric interpretation (P0) | Implemented, tested | Corrected TN definition: baseline FPR is **0.5** (8 FP / 8 TN), not the previously reported 1.0; 3x3 confusion matrices sum to dataset size (asserted); reviewer agreement split into exact (0.50 -> 0.8333) and confirmation (0.6667 -> 1.0); grounding renamed `evidence_grounding_reference_presence` | Earlier Phase 5A FPR figure is superseded by this correction |
| Exact version provenance (P1) | Implemented, independently tested | Migration 0006 adds source_refs + status to version rows; `knowledge_governance` asserts v1->v2 history with refs and actors | Pre-0006 version rows keep `[]` refs; new versions are exact |
| Atomic governance transitions + audit (P1) | Implemented, independently tested | Approve/revoke converted to single transactions with in-tx audit; test counts audit rows for approve/correct/revoke | Denied-transition auditing remains at the error layer |
| Declared resource budgets (P1) | Implemented, tested | Hard budget unit test (oversized first item excluded); integration hard-budget retrieval case; analysis caps via HORSE_ANALYSIS_MAX_OBSERVATIONS / HORSE_ANALYSIS_TOKEN_BUDGET with `incomplete_budget` status | Default budgets: 200 observations / 20k tokens per run |
| Interpretations of revoked knowledge (P1) | Implemented, independently tested | `GET /knowledge/{id}/interpretations`; test revokes after analysis and asserts `associated_knowledge_revoked: true` | Association is via the analysis run's knowledge set (run-level provenance) |
| Knowledge supervision interfaces (P2) | Implemented (build-verified) | WebUI: all-status supervision list, approve/revoke by ID, version history, linked interpretations; API requires reviewer/supervisor/architect for supervision list | UI verified by production build, not browser-driven tests |
| Commit-specific evaluation artifacts (P2) | Implemented | `run-<dataset-sha8>-<commit8>.json` per run + `latest.json`; workspace-dirty flag recorded; CI uploads `evaluation-results-<sha>` artifact | Artifact records the commit of the code it measured; regenerate after committing code changes |

## Consistency & pilot qualification (2026-12-28)

| Priority | Classification | Evidence | Remaining limitation |
|---|---|---|---|
| 1. Canonical state consistency | Implemented, independently tested | `consistency` checker (claims vs latest review, coverage without confirmed claim, knowledge vs version history, snapshot hashes, run state) as CLI, API, and gate; clean on fresh engagements, detects seeded violations; analysis run status now persisted (`incomplete_budget` stored, not only reported); 1 MiB request-body cap returns 413 in the security regression | Running the checker against the long-lived local dev DB reports 2 violations (one test-seeded, one pre-hash legacy snapshot) — preserved and labeled in `docs/operations/pilot-qualification.md`, not repaired |
| 2. Accurate historical provenance | Implemented, independently tested | Immutable `knowledge_transitions` (proposed -> approved -> revoked asserted in order), version rows with source refs, pre-0007 history explicitly labeled as a legacy baseline rather than reconstructed | Legacy rows cannot be made exact retroactively; the label is the accurate record |
| 3. Reliable operational resource limits | Implemented, tested | Char-accurate hard retrieval budget; analysis observation/token caps persisted in run config + status; 1 MiB body limit (413); compose memory/CPU limits from Phase 4 | No per-principal rate limiting yet |
| 4. Complete supervision and review | Implemented (build-verified) | Status endpoint returns claims (with revisions), runs, knowledge counts; WebUI review workbench (confirm/reject/inconclusive by claim ID) and knowledge supervision; consistency visible in WebUI API + TUI | Browser-driven UI tests still absent; verification is build + API-level |
| 5. Measurable, independently verified behavior | Implemented, independently tested | `consistency_and_deployed_behavior` measures the deployed DB path (grounded interpretations per labeled case, stored status matches reported); reference evaluator kept separate per the P0 correction | Deployed behavior measured for the deterministic heuristic only |
| Pilot qualification | Qualified (controlled pilot) | `docs/operations/pilot-qualification.md`: qualified configuration, evidence, explicit non-qualifying conditions, go/no-go boundaries | Not a production qualification |

No new frameworks, memory systems, or infrastructure were introduced in
this pass; the work is consistency, provenance, limits, supervision, and
measurement on the existing architecture.

## Findings closure + architecture freeze (2026-12-28)

| Finding | Classification | Evidence |
|---|---|---|
| 01 Revocation transition metadata | Corrected, independently tested | Prior status/version captured before update (post-update read recorded `revoked` as its own predecessor); gate now asserts complete from/to status+version tuples, incl. `approved/v2 -> revoked/v2` |
| 02 Analysis finalization atomicity | Corrected, independently tested | Status/token/latency now commit inside the analysis transaction; a test forces the finalization UPDATE to raise and asserts no partial run/interpretations persist |
| 03 Coverage semantics | Corrected (checker invariant replaced) | Formal definition in `docs/operations/coverage-semantics.md`: assessed-with-no-issue is legitimate; the violation is `assessed` with no assessment record at all. Both directions gate-tested |
| 04 Processing-oriented resource limits | Recorded as unqualified backlog (per direction) | Cheap retrieval fix applied (SQL LIMIT); DB resource governance, rate limiting, and load-tested memory behavior are a separate production backlog in `docs/operations/reliability-and-quality.md` — not claimed |

**Architecture freeze (ADR-FREEZE):** The foundational architecture is
frozen at pilot-v0.1.0. No new frameworks, memory systems, orchestration,
or infrastructure are to be introduced without a separately approved ADR
demonstrating a technical requirement that the frozen architecture
cannot meet. Corrections within the existing components remain in scope.

## Review, integrity, and list-honesty corrections (2026-12-28)

| Finding | Classification | Evidence | Remaining limitation |
|---|---|---|---|
| 01 Authoritative rationale policy | Corrected, independently tested | `validate_rationale` in `review_claim`; missing/short rationale → 422 in `security_controls_regression`; unit test `rationale_policy_is_authoritative` | Historical reviews recorded before this rule may still have empty rationale |
| 02 Human-visible review revision | Corrected, independently tested | Required `expected_revision`; stale/concurrent submit → 409; WebUI submits the inspected revision and blocks adjudication if the claim later changes | Does not add multi-reviewer assignment or locking UI beyond the revision contract |
| 03 Granular evidence integrity states | Corrected, independently tested | `classify_integrity_status`; `review_and_integrity_contract` distinguishes `unavailable` vs `integrity_failure` vs `expired`; UI shows `verification_pending` while retrieval is in flight | Storage transport errors are reported as `unavailable`, not as a separate outage class |
| 04 Page-local filtering | Documented and shown in UI | DataTable hint states that search applies to the loaded page | Global search/server-side sorting remain P3 scalability work |
| 05 Enterprise identity | Deferred production backlog | Pilot bearer token in `sessionStorage`; ADR-003 IdP/OIDC still deferred | Requires centralized IdP, session expiry/revocation, secure storage, credential rotation, org isolation, and session auditing before production qualification |

Controlled-pilot release: `docs/releases/pilot-v0.1.0.md`, tag
`pilot-v0.1.0`. Fresh isolated pilot database verified clean
(consistency 0, verify 0/0); the historical development database remains
explicitly non-qualified.

## LLM provider configuration (2026-12-28, experimental surface)

- Configuration belongs on the server: `HORSE_LLM_PROVIDER`,
  `HORSE_LLM_BASE_URL`, `HORSE_LLM_API_KEY` (or provider-specific env),
  optional `HORSE_LLM_MODEL` / `HORSE_LLM_MODELS`. Keys are never
  accepted from or returned to the browser (live-verified).
- Autodetection: candidates come from server-side signals; model lists
  are probed live (`/models`, `/api/tags`, 2s timeout) with explicit
  `live|fallback|unavailable` outcomes. Verified live against a mock
  OpenAI-compatible provider (models discovered, selection recorded,
  key absent from responses) and in the browser test.
- Selection: WebUI dropdown of detected provider/model options;
  `POST /llm/selection` is supervisor/architect-only and audited.
- The deployed default remains the deterministic offline classifier;
  LLM-backed generation is not enabled in the controlled pilot. This
  preserves the experimental-vs-demonstrated distinction: a selection
  is configuration for future measured evaluation, not a capability claim.
