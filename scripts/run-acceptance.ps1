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
$ErrorActionPreference = "Continue"  # cargo writes warnings to stderr
$lines = cargo test --workspace 2>&1
$code = $LASTEXITCODE
$lines | ForEach-Object { Write-Output $_ }
if ($code -ne 0) { Write-Error "acceptance: cargo test failed"; exit 1 }
$joined = $lines -join "`n"
foreach ($gate in @("phases_1_to_3_integration", "security_controls_regression", "s3_adapter_against_mock_s3")) {
  if ($joined -notmatch "$gate \.\.\. ok") {
    Write-Error "acceptance: mandatory gate '$gate' did not pass (skipped/missing counts as failure)"
    exit 1
  }
}
Write-Output "ACCEPTANCE: all mandatory gates ran and passed."
