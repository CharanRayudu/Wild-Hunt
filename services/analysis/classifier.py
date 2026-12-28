"""HORSE AI evidence-analysis boundary (WP-06, Table 15: Python + Pydantic).

The ONLY Python component in the stack (§11). Read-only redacted evidence in,
provisional claims out — over the same HTTP API as every other client.
It has no execution or policy authority (ADR-003): it may POST /claims with
status forced to `unreviewed` server-side, and can never review or set scope.
Model failure must not affect the control plane.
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


def classify(redacted_summary: str, requirement_id: str, observation_ids: list[str]) -> ProvisionalClaim | None:
    """Return a provisional interpretation with explicit uncertainty, or None."""
    text = (redacted_summary or "").lower()
    if not any(m in text for m in SUSPICIOUS_MARKERS):
        return None  # no heuristic marker: inconclusive, NOT clean — no claim filed
    return ProvisionalClaim(
        requirement_id=requirement_id,
        observation_ids=observation_ids,
        uncertainty="heuristic marker match; competing benign explanations remain",
        alternative_explanation="fixture/debug configuration or expected error handling",
    )
