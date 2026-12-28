#!/usr/bin/env bash
# HORSE acceptance gate (closure): mandatory integration + security tests.
set -euo pipefail
docker compose up -d postgres
for i in $(seq 1 30); do
  docker compose exec -T postgres pg_isready -U horse >/dev/null 2>&1 && break
  sleep 2
done
export DATABASE_URL_TEST="${DATABASE_URL_TEST:-postgres://horse:horse-pilot-only@127.0.0.1:5433/horse}"
out="$(cargo test --workspace 2>&1)"
echo "$out"
for gate in phases_1_to_3_integration security_controls_regression s3_adapter_against_mock_s3; do
  grep -q "$gate ... ok" <<<"$out" || { echo "acceptance: mandatory gate '$gate' did not pass" >&2; exit 1; }
done
echo "ACCEPTANCE: all mandatory gates ran and passed."
