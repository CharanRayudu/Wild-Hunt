# Controlled Evidence-Assurance Pilot Qualification

Date: 2026-12-28 · System: HORSE / Wild-Hunt · Decision: **Qualified as a
controlled pilot** within the boundaries below. This is not a production
qualification.

## Qualified configuration
- Rust/Tokio/Axum server + PostgreSQL (canonical blackboard), local or
  S3-compatible digest-verified vault, React WebUI + Ratatui TUI.
- `HORSE_ENV=pilot` or `production` with server-side principals
  (development header-auth is not a qualified configuration).
- Fresh PostgreSQL database (the CI service database is the reference).
- Approved-scope use: owner-declared `included` fixtures only, human
  independent review for every published finding, publication gate on.

## Qualification evidence
- Mandatory gates green locally (`scripts/run-acceptance.*`) and in CI:
  auth fail-closed, least-privilege, evidence publication, knowledge
  governance, consistency + deployed behavior, S3 adapter + external
  S3-compatible server, evaluation reproducibility.
- `consistency-check` on a fresh engagement: 0 violations; seeded
  inconsistencies are detected (integration gate).
- GitHub Actions run 52367384835 on `main` (commit 048835a) passed all
  mandatory gates, the evaluation step, and the WebUI build.
- Backup/restore drill + `verify-vault`: recovered artifacts verified.

## Known non-qualifying conditions (explicit)
1. The long-lived local development database is **not** qualified data:
   `consistency-check` against it reports 2 violations (one deliberately
   seeded by the consistency test itself; one pre-hash legacy review
   snapshot from before hashed snapshots existed). It also holds 40
   observations dispositioned `unavailable_legacy`. These records are
   preserved and labeled, never silently repaired or deleted.
2. MinIO itself is unobtainable (vendor distribution withdrawn); storage
   qualification rests on the local adapter plus an independent
   S3-compatible server (moto), not on MinIO.
3. The OTel fixture is a capture receiver, not a full collector.
4. Evaluation numbers are fixture-scale reference-predictor results, not
   deployed accuracy; deployed behavior is separately gate-tested.
5. Retention/RPO/RTO values are proposed, owner approval pending.

## Go / no-go for pilot use
GO for: single-organization, owner-controlled fixtures, supervised
assessment with independent review, offline analysis and knowledge
governance as implemented.
NO-GO for: production data, multi-tenant hosting, unattended operation
without a supervisor able to stop/revoke, or any use outside
owner-approved scope.

## Production identity backlog (not qualified)
Enterprise deployment still requires centralized identity management,
session expiration, revocation, secure session storage, credential
rotation, organization-level isolation, and security-relevant session
auditing. The controlled-pilot bearer-token configuration does not
satisfy those requirements.
