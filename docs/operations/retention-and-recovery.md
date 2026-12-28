# Retention, Scope Expiration, and Recovery Objectives (Phase 4.1, P2)

These are pilot objectives. They define behavior the platform must not
silently contradict; owner approval is required to change them.

## Scope expiration
- A scope item may carry `expires_at` (RFC3339). An expired inclusion does
  **not** authorize work: `Policy::check_authorized` requires
  `expires_at IS NULL OR expires_at > now()` for both the scope item and the
  engagement. Verified by `evidence_publication_gate` (expired 2000-01-01
  inclusion denies).
- Engagements may carry `expires_at` with the same semantics.
- Expired and excluded items remain visible in the scope/coverage ledger;
  expiration never rewrites history (scope rows are immutable).

## Evidence retention
- Original artifacts are retained, digest-verified, for the life of the
  engagement plus **90 days** after engagement close (proposed pilot value).
- Retention expiry is a disposition decision by the application owner and
  security architect, recorded as an audit event; expired evidence is
  reported as expired, never replaced or silently dropped (spec section 13).
- Confirmed-finding traceability depends on retained bytes: if the vault
  bytes for a finding are gone or fail integrity, the finding is withheld
  from publication by the publication gate.

## Recovery objectives (proposed pilot targets)
- **RPO: 24 hours** — daily `scripts/backup.*` (PostgreSQL custom-format
  dump + vault archive + manifest with git commit).
- **RTO: 4 hours** — restore into a separate database with
  `scripts/restore.*`, then verify every recovered artifact with
  `horse-server verify-vault [engagement-id]` before returning to service.
- Recovery is not complete at "dump restored": it is complete only when
  `verify-vault` reports `failed: []` for the recovered scope.
- Demonstrated 2026-12-28: backup of the live pilot DB, restore to
  `horse_restore` (30 engagements), recovered engagement verified 1/1
  artifacts (exit 0). The same check correctly failed for older dev-DB
  observations whose bytes lived in ephemeral test vaults (22 missing) —
  those findings would be withheld, which is the intended behavior.

## Backup integrity rules
- A backup without its vault archive is a partial backup and must be
  labeled as such in the manifest.
- Restores default to a *separate* database (`horse_restore`); overwriting
  the production database is a deliberate, separately approved action.
