# ADR-HERMES: Selective Hermes Agent Architecture Study

Date: 2026-12-28 · Status: Accepted (selective adoption) · Evidence level:
documentation-level review of the official NousResearch/hermes-agent
repository (README, docs site, memory/context source layout) per HORSE
spec section 2. No Hermes code was audited line-by-line, version-pinned, or
run; no Hermes component is adopted as a dependency. Hermes is a
general-purpose self-improving agent runtime; HORSE is an evidence
assurance platform. Patterns are evaluated for the assurance use case only.

## Patterns evaluated

| Hermes pattern (as documented) | HORSE decision | Justification |
|---|---|---|
| Separation of persistent knowledge from historical records (agent-curated memory vs session history) | **Adopt** | Mirrors HORSE's existing separation (observations vs knowledge). Implemented as `knowledge_items` distinct from observations/analysis_runs in Phase 5A. |
| Bounded working context (context compression, budgets, spill) | **Adopt** | Knowledge retrieval is bounded by an explicit character budget (default 4000) in `knowledge::retrieve_knowledge`; evaluation config records top-k. |
| Searchable session history (FTS5 session search + summarization) | **Adapt** | Search over *analysis history* (runs + interpretations) by engagement, not free-form chat recall. Implemented as analysis listing; full-text search deferred. |
| Knowledge versioning and correction (skills/memory self-improve, versioned edits) | **Adapt** | Versioning adopted (`knowledge_versions`, corrections create a new version), but self-modification is **rejected**: corrections are human-authored and return the item to `proposed` until re-approved. |
| Context preservation between sessions (session persistence, resume) | **Adapt** | HORSE already persists engagements/blackboard in PostgreSQL; analysis runs are the durable cross-session record. No separate session store introduced. |
| Explicit memory budgets (recall caps, token accounting) | **Adopt** | Character budget on retrieval + token estimates recorded per analysis run and in the evaluation framework. |
| Human visibility into retained information (memory providers inspectable, user modeling) | **Adopt** | WebUI/TUI expose approved knowledge with provenance, approval status and revocation; only approved knowledge is retrievable. |
| Autonomous skill creation / self-improvement loop | **Reject** | Conflicts with HORSE ADR-003/005: model output must not become authoritative or self-modifying without human approval. |
| Agent memory as a plugin runtime with external providers | **Reject (as runtime)** | HORSE keeps one governed store with engagement isolation; embedding a second agent runtime would break the trust model. Provider-style storage remains behind the existing `ArtifactStore`-style abstractions. |
| Scheduled unattended automations / subagent delegation | **Reject for 5A** | Phase 5A is offline analysis over already-collected evidence; unattended interaction is out of scope. |

## Consequences
Phase 5A implements the Adopt/Adapt rows only. Anything Hermes-like that
would let model-generated content approve itself, edit approved knowledge,
or act outside previously collected evidence is explicitly out of the design.
