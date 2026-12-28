# Evaluation: Reference Harness vs Deployed Behavior

**Reference evaluator (this folder):** `evaluate.py` runs a deterministic
reference predictor over private labeled fixtures and reports corrected
one-vs-rest metrics, a 3x3 confusion matrix, abstention, retrieval P@3,
reviewer agreement (exact and confirmation), token estimates, and latency.
These numbers describe the *reference predictor on fixtures*.

**Deployed behavior:** `horse-server knowledge::run_offline_analysis` runs
over live engagement evidence in PostgreSQL, writes `analysis_runs` and
proposed `interpretations`, respects declared budgets, and creates no
claims. The mirrored Python module is `services/analysis/classifier.py`.
The harness does **not** exercise the deployed HTTP/DB path; its metrics
must not be reported as deployed application accuracy.

Artifacts: each run writes `results/latest.json` plus a reproducible
`results/run-<dataset-sha8>-<commit8>.json` recording dataset hash, model
configuration, and the source commit (with a dirty-workspace flag).
