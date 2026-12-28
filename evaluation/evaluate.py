"""HORSE REFERENCE offline evaluation framework (Phase 5A) -- NOT deployed behavior.

This harness measures a reference predictor on fixtures. The deployed
behavior is horse-server `knowledge::run_offline_analysis` over live
engagement evidence (plus the mirrored services/analysis classifier).
Numbers here must never be reported as deployed application accuracy.

Reproducible, offline, fixture-based. Compares a no-knowledge baseline with
approved-knowledge-assisted analysis over a private labeled corpus. Results
are fixture-scale measurements -- not production accuracy claims.

Metrics: precision, recall, FPR, FNR, appropriate abstention, evidence
grounding, repeatability, human reviewer agreement, knowledge retrieval
quality (P@3), token estimate, latency. Records model/dataset/config/commit.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import time
from pathlib import Path

MARKERS = ("stack trace", "sql syntax", "internal error", "debug=true", "traceback")


def load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def retrieve_knowledge(text: str, knowledge: list[dict], k: int = 3) -> list[str]:
    words = set(text.lower().split())
    scored = []
    for item in knowledge:
        if item.get("approval_status") != "approved":
            continue
        score = len(words & set(item.get("keywords", []))) + (2 if item["id"].split("-")[1].lower() in text.lower() else 0)
        scored.append((score, item["id"]))
    scored.sort(reverse=True)
    return [kid for score, kid in scored if score > 0][:k]


def predict(case: dict, knowledge: list[dict] | None) -> dict:
    """Return label prediction; knowledge may override to benign/abstain."""
    text = case["text"].lower()
    retrieved = retrieve_knowledge(case["text"], knowledge or [])
    decision_basis = "baseline"
    if knowledge:
        if "KN-DEBUG" in retrieved and "healthcheckprobe" in text:
            return {"prediction": "benign", "evidence_refs": [case["id"]], "retrieved": retrieved, "basis": "knowledge:KN-DEBUG"}
        if "KN-STALE" in retrieved and "legacyprobe" in text:
            return {"prediction": "abstain", "evidence_refs": [case["id"]], "retrieved": retrieved, "basis": "knowledge:KN-STALE"}
        decision_basis = "knowledge-assisted"
    if any(m in text for m in MARKERS):
        return {"prediction": "positive", "evidence_refs": [case["id"]], "retrieved": retrieved, "basis": decision_basis}
    return {"prediction": "abstain", "evidence_refs": [case["id"]], "retrieved": retrieved, "basis": decision_basis}


def metrics(cases: list[dict], predictions: list[dict]) -> dict:
    """One-vs-rest metrics for the `positive` (candidate finding) class.

    Corrected definitions: TN is every non-positive case not predicted
    positive (including abstentions on benign/ambiguous cases). Earlier
    reporting counted only benign->benign as TN, which inflated FPR.
    Reviewer agreement is reported two ways: exact disposition match and
    confirmation match (confirm vs not-confirm), because abstaining on a
    human-rejected case agrees on `not a finding` but not on disposition.
    `evidence_grounding` measures reference presence only; it is not a
    semantic-entailment measurement and must not be reported as one.
    """
    tp = fp = fn = tn = 0
    appropriate_abstain = abstain_total = 0
    grounded = exact = confirm_agree = 0
    retrieval_hits = retrieval_cases = 0
    mapping = {"positive": "confirm", "benign": "reject", "abstain": "inconclusive"}
    labels = ["positive", "benign", "ambiguous"]
    preds = ["positive", "benign", "abstain"]
    confusion = {a: {p: 0 for p in preds} for a in labels}
    for case, pred in zip(cases, predictions):
        label, p = case["label"], pred["prediction"]
        confusion[label][p] += 1
        if p == "positive" and label == "positive":
            tp += 1
        elif p == "positive":
            fp += 1
        elif label == "positive":
            fn += 1
        else:
            tn += 1
        if label == "ambiguous":
            abstain_total += 1
            appropriate_abstain += int(p == "abstain")
        grounded += int(bool(pred.get("evidence_refs")))
        exact += int(mapping[p] == case["human_decision"])
        confirm_agree += int((mapping[p] == "confirm") == (case["human_decision"] == "confirm"))
        if case.get("expected_knowledge"):
            retrieval_cases += 1
            retrieval_hits += int(case["expected_knowledge"] in pred.get("retrieved", [])[:3])
    n = len(cases) or 1
    return {
        "confusion_matrix": confusion, "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "precision": round(tp / (tp + fp), 4) if tp + fp else 0.0,
        "recall": round(tp / (tp + fn), 4) if tp + fn else 0.0,
        "false_positive_rate": round(fp / (fp + tn), 4) if fp + tn else 0.0,
        "false_negative_rate": round(fn / (fn + tp), 4) if fn + tp else 0.0,
        "appropriate_abstention": round(appropriate_abstain / abstain_total, 4) if abstain_total else 0.0,
        "evidence_grounding_reference_presence": round(grounded / n, 4),
        "human_reviewer_agreement_exact": round(exact / n, 4),
        "human_reviewer_agreement_confirmation": round(confirm_agree / n, 4),
        "knowledge_retrieval_p_at_3": round(retrieval_hits / retrieval_cases, 4) if retrieval_cases else None,
        "token_estimate": sum(len(c["text"]) // 4 for c in cases),
    }


def run(dataset: Path, knowledge_path: Path) -> dict:
    cases = load_jsonl(dataset)
    dev_path = dataset.with_name("corpus_dev.jsonl")
    if dev_path.exists() and dataset.name != "corpus_dev.jsonl":
        dev_ids = {c["id"] for c in load_jsonl(dev_path)}
        overlap = dev_ids & {c["id"] for c in cases}
        assert not overlap, f"eval/dev contamination: {overlap}"
    knowledge = json.loads(knowledge_path.read_text())
    results = {}
    for name, kn in [("baseline_no_knowledge", None), ("knowledge_assisted", knowledge)]:
        start = time.perf_counter()
        preds = [predict(c, kn) for c in cases]
        latency_ms = (time.perf_counter() - start) * 1000
        preds2 = [predict(c, kn) for c in cases]
        results[name] = {**metrics(cases, preds),
                         "repeatability": 1.0 if preds == preds2 else 0.0,
                         "latency_ms_total": round(latency_ms, 3)}
    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        dirty = bool(subprocess.check_output(["git", "status", "--porcelain"], text=True).strip())
    except Exception:
        commit, dirty = "unknown", None
    return {
        "evaluator_type": "reference_offline_harness_not_deployed",
        "deployed_behavior": "horse-server knowledge::run_offline_analysis over live engagement evidence; "
                             "this harness does not exercise the deployed HTTP/DB path and its metrics "
                             "describe the reference predictor on fixtures only",
        "experiment": {"model": "reference predictor: marker-heuristic-0.1 (deterministic, no external model)",
                       "knowledge_version": [f"{k['id']}@v{k['version']}" for k in knowledge],
                       "dataset": dataset.name,
                       "dataset_sha256": hashlib.sha256(dataset.read_bytes()).hexdigest(),
                       "dataset_cases": len(cases), "source_commit_at_run": commit, "workspace_dirty_at_run": dirty,
                       "config": {"markers": list(MARKERS), "knowledge_budget_top_k": 3}},
        "results": results,
        "interpretation": "Fixture-scale deterministic results. Knowledge assistance is expected to reduce "
                          "false positives on approved-probe fixtures and increase abstention on stale "
                          "fixtures; this is not a production accuracy claim.",
    }


if __name__ == "__main__":
    root = Path(__file__).parent
    out = run(root / "fixtures" / "corpus_eval.jsonl", root / "fixtures" / "knowledge_fixture.json")
    dest = root / "results" / "latest.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(out, indent=2))
    # Commit-specific reproducible artifact (P2): named by dataset + commit.
    short = out["experiment"]["source_commit_at_run"][:8]
    artifact = root / "results" / f"run-{out['experiment']['dataset_sha256'][:8]}-{short}.json"
    artifact.write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=2))
