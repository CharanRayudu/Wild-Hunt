# HORSE acceptance gate (closure): mandatory integration + security tests.
# Fails if PostgreSQL is unavailable or the DB-gated tests did not actually run.
$ErrorActionPreference = "Stop"
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
docker compose up -d postgres | Out-Null
for ($i = 0; $i -lt 30; $i++) {
  docker compose exec -T postgres pg_isready -U horse 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep 2
}
if (-not $env:DATABASE_URL_TEST) {
  $env:DATABASE_URL_TEST = "postgres://horse:horse-pilot-only@127.0.0.1:5433/horse"
}
# Real S3 gate: prefer a running MinIO (HORSE_S3_TEST_ENDPOINT); otherwise
# start the moto S3-compatible server. If neither is possible the gate fails.
$s3proc = $null
if ($env:HORSE_S3_TEST_ENDPOINT) {
  curl.exe -s -o $null --max-time 3 $env:HORSE_S3_TEST_ENDPOINT | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Output "configured S3 endpoint unreachable; starting local S3-compatible server instead"
    Remove-Item Env:HORSE_S3_TEST_ENDPOINT
  }
}
if (-not $env:HORSE_S3_TEST_ENDPOINT) {
  $s3proc = Start-Process python -ArgumentList "-m moto.server -p5000 -H127.0.0.1" -NoNewWindow -PassThru
  Start-Sleep 4
  $env:HORSE_S3_TEST_ENDPOINT = "http://127.0.0.1:5000"
  $env:HORSE_S3_TEST_ACCESS_KEY = "horse"
  $env:HORSE_S3_TEST_SECRET_KEY = "horse-pilot-only"
}
$ErrorActionPreference = "Continue"  # cargo writes warnings to stderr
$lines = cargo test --locked --workspace 2>&1
$code = $LASTEXITCODE
$lines | ForEach-Object { Write-Output $_ }
if ($code -ne 0) { Write-Error "acceptance: cargo test failed"; exit 1 }
$joined = $lines -join "`n"
foreach ($gate in @("phases_1_to_3_integration", "security_controls_regression", "s3_adapter_against_mock_s3", "evidence_publication_gate", "concurrent_lifecycle_consistency", "s3_real_server_integration", "knowledge_governance", "consistency_and_deployed_behavior", "review_and_integrity_contract")) {
  if ($joined -notmatch "$gate \.\.\. ok") {
    Write-Error "acceptance: mandatory gate '$gate' did not pass (skipped/missing counts as failure)"
    exit 1
  }
}
if ($s3proc) { Stop-Process -Id $s3proc.Id -ErrorAction SilentlyContinue }
Write-Output "ACCEPTANCE: all mandatory gates ran and passed."
