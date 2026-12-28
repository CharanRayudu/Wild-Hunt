#!/usr/bin/env bash
# HORSE acceptance gate (closure): mandatory integration + security tests.
set -euo pipefail
docker compose up -d postgres
for i in $(seq 1 30); do
  docker compose exec -T postgres pg_isready -U horse >/dev/null 2>&1 && break
  sleep 2
done
export DATABASE_URL_TEST="${DATABASE_URL_TEST:-postgres://horse:horse-pilot-only@127.0.0.1:5433/horse}"
# Real S3 gate: use HORSE_S3_TEST_ENDPOINT (e.g. MinIO) or start moto's
# S3-compatible server; without either, the mandatory gate fails.
S3PID=""
if [ -z "${HORSE_S3_TEST_ENDPOINT:-}" ]; then
  python3 -m moto.server -p5000 -H127.0.0.1 >/tmp/moto.log 2>&1 &
  S3PID=$!
  sleep 4
  export HORSE_S3_TEST_ENDPOINT="http://127.0.0.1:5000" HORSE_S3_TEST_ACCESS_KEY=horse HORSE_S3_TEST_SECRET_KEY=horse-pilot-only
fi
trap '[ -n "$S3PID" ] && kill "$S3PID" || true' EXIT
out="$(cargo test --locked --workspace 2>&1)"
echo "$out"
for gate in phases_1_to_3_integration security_controls_regression s3_adapter_against_mock_s3 evidence_publication_gate concurrent_lifecycle_consistency s3_real_server_integration knowledge_governance consistency_and_deployed_behavior review_and_integrity_contract; do
  grep -q "$gate ... ok" <<<"$out" || { echo "acceptance: mandatory gate '$gate' did not pass" >&2; exit 1; }
done
echo "ACCEPTANCE: all mandatory gates ran and passed."
