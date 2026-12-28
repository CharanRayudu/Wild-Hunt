"""Evaluation framework tests (Phase 5A): metrics and reproducibility."""
from pathlib import Path

from evaluate import load_jsonl, metrics, predict, retrieve_knowledge, run


def test_datasets_are_disjoint():
    root = Path(__file__).parent / "fixtures"
    eval_ids = {c["id"] for c in load_jsonl(root / "corpus_eval.jsonl")}
    dev_ids = {c["id"] for c in load_jsonl(root / "corpus_dev.jsonl")}
    assert not (eval_ids & dev_ids), "evaluation data must stay separate from dev data"


def test_reproducibility_and_metrics():
    out = run(Path(__file__).parent / "fixtures" / "corpus_eval.jsonl",
              Path(__file__).parent / "fixtures" / "knowledge_fixture.json")
    for arm in out["results"].values():
        assert arm["repeatability"] == 1.0
        assert 0.0 <= arm["precision"] <= 1.0
        assert arm["evidence_grounding_reference_presence"] == 1.0
        assert sum(sum(r.values()) for r in arm["confusion_matrix"].values()) == 24
    assisted = out["results"]["knowledge_assisted"]
    baseline = out["results"]["baseline_no_knowledge"]
    # The approved-probe knowledge exists precisely to cut these false positives.
    assert assisted["precision"] >= baseline["precision"]
    assert out["experiment"]["dataset_cases"] == 24


def test_corrected_metric_definitions():
    out = run(Path(__file__).parent / "fixtures" / "corpus_eval.jsonl",
              Path(__file__).parent / "fixtures" / "knowledge_fixture.json")
    base = out["results"]["baseline_no_knowledge"]
    # With proper TN (all non-positive not predicted positive), the baseline
    # FPR is 8 FP / (8 FP + 8 TN) = 0.5 -- not the previously reported 1.0.
    assert base["fp"] == 8 and base["tn"] == 8 and base["false_positive_rate"] == 0.5
    assert out["evaluator_type"] == "reference_offline_harness_not_deployed"


def test_retrieval_only_uses_approved_knowledge():
    knowledge = [
        {"id": "KN-DEBUG", "approval_status": "revoked", "keywords": ["healthcheckprobe"], "body": "x"},
        {"id": "KN-OK", "approval_status": "approved", "keywords": ["healthcheckprobe"], "body": "y"},
    ]
    assert retrieve_knowledge("HealthCheckProbe event", knowledge) == ["KN-OK"]
    assert predict({"id": "t", "text": "plain 200 ok"}, knowledge)["evidence_refs"] == ["t"]
