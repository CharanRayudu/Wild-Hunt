# Coverage Semantics (formal definition, Phase 5A closure)

Coverage and finding disposition are different concepts. Coverage records
whether a declared requirement was examined; a finding records what an
independent reviewer established from evidence.

| Coverage status | Meaning | Confirmed finding required? |
|---|---|---|
| `not_assessed` | Declared, not yet examined | No |
| `assessed` | Examined; no issue observed, or examination recorded | No |
| `assessed` (with claim) | Examined; a claim was filed and reviewed | Only if the review confirms |
| `inconclusive` | Examined; evidence insufficient or conflicting | No |
| `excluded` | Owner-declared exclusion | No (never tested, disclosed as such) |

## Consistency rule (implemented in `consistency.rs`)
The violation is **not** "assessed without a confirmed claim" — that is a
normal, legitimate outcome. The violation is `assessed` with **no
assessment record at all**: no recorded reason, no claim (of any
disposition) for the requirement, and no suite run for the engagement.
Reports continue to disclose `not_assessed` and `excluded` items, and
`assessment_status` distinguishes complete / incomplete_coverage /
withheld_evidence.
