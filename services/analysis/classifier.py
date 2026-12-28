"""DEPLOYED analysis boundary (WP-06, Table 15: Python + Pydantic).

This module mirrors the deployed horse-server offline analysis behavior.
It is NOT the reference evaluator: evaluation/evaluate.py is an offline
measurement harness whose numbers describe fixture performance of a
reference predictor, not live deployed behavior. Keep them distinct.

The ONLY Python component in the stack (§11). Read-only redacted evidence in,
provisional claims out — over the same HTTP API as every other client.
It has no execution or policy authority (ADR-003): it may POST /claims with
status forced to `unreviewed` server-side, and can never review or set scope.
Model failure must not affect the control plane.

Automation here means triage within approved scope: cluster observations,
file provisional claims for marker-bearing evidence, leave the rest
inconclusive — never confirm a finding.
"""
from __future__ import annotations

from pydantic import BaseModel

# Evidence-handling heuristics only — never proof of a finding.
SUSPICIOUS_MARKERS = ("stack trace", "sql syntax", "internal error", "debug=true", "traceback")


class ProvisionalClaim(BaseModel):
    requirement_id: str
    observation_ids: list[str]
    uncertainty: str
    alternative_explanation: str
    model_version: str = "offline-classifier-0.1"


def marker_category(summary: str) -> str | None:
    text = (summary or "").lower()
    return next((m for m in SUSPICIOUS_MARKERS if m in text), None)


def cluster_observations(observations: list[dict]) -> dict[str, list[str]]:
    """Group observations by (source, marker category) for reviewer triage."""
    clusters: dict[str, list[str]] = {}
    for obs in observations:
        key = f"{obs['source_id']}::{marker_category(obs.get('summary', '')) or 'no-marker'}"
        clusters.setdefault(key, []).append(obs["id"])
    return clusters


def classify(redacted_summary: str, requirement_id: str, observation_ids: list[str]) -> ProvisionalClaim | None:
    """Return a provisional interpretation with explicit uncertainty, or None."""
    if marker_category(redacted_summary) is None:
        return None  # no heuristic marker: inconclusive, NOT clean — no claim filed
    return ProvisionalClaim(
        requirement_id=requirement_id,
        observation_ids=observation_ids,
        uncertainty="heuristic marker match; competing benign explanations remain",
        alternative_explanation="fixture/debug configuration or expected error handling",
    )
