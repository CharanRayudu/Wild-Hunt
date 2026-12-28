# Operational Reliability and Evidence Quality — Measured 2026-12-28

Small-sample operational measurements on approved offline fixtures.
These are pilot measurements, not production SLO evidence.

## Operational reliability (approved fixtures, local)
| Measurement | Result |
|---|---|
| Mandatory integration suite, repeated | **3/3 runs passed, 8/8 tests each** |
| Suite wall time (cargo invocation included) | 5.5s, 3.9s, 3.8s |
| Unit suite | 18/18 |
| GitHub CI backend acceptance | ~2 min per run, green on `main` |
| Backup -> restore -> verify drill | 30 engagements restored; recovered engagement artifacts 1/1 |
| Fresh isolated DB (`horse_pilot`) | `consistency-check` 0 violations; `verify-vault` 0/0, exit 0 |
| Browser supervision test (Edge, playwright-core) | Pass: status/report load, analysis + knowledge panels, review workbench visible; screenshot `webui/browser-test-results/supervision.png` |

## Evidence quality (offline evaluation fixtures, corrected metrics)
Reference predictor on the 24-case labeled fixture (see
`evaluation/results/latest.json` for the versioned artifact):
baseline precision 0.50 / FPR 0.50 / abstention 0.50; knowledge-assisted
precision 1.00 / FPR 0.00 / abstention 1.00; reviewer agreement
(exact) 0.50 -> 0.8333, (confirmation) 0.6667 -> 1.00; repeatability 1.0.
Deployed-path behavior is separately gate-tested
(`consistency_and_deployed_behavior`). Fixture scale only — no
production accuracy claim is made from these numbers.

## Explicitly unqualified (production backlog, Finding 04)
- Comprehensive database resource limits and connection governance
  under load.
- Per-principal rate limiting.
- Load-tested memory/CPU behavior of the service and vault.
- Real MinIO qualification (vendor distribution withdrawn).
- Full OpenTelemetry collector with span-query assertions.
These items are recorded as a separate production-qualification backlog
in the ADR matrix. They do not block the controlled pilot, and they
must not be represented as qualified until measured.
