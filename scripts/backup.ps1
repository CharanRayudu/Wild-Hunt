# HORSE backup (Phase 4): PostgreSQL custom-format dump + vault archive + manifest.
param([string]$OutDir = "backups")
$ErrorActionPreference = "Stop"
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
New-Item -ItemType Directory -Force $OutDir | Out-Null
$cid = (docker compose ps -q postgres).Trim()
if (-not $cid) { throw "postgres container not running (docker compose up -d postgres)" }
docker exec $cid sh -c "pg_dump -U horse -Fc horse > /tmp/horse-$ts.dump"
docker cp "${cid}:/tmp/horse-$ts.dump" "$OutDir/horse-$ts.dump" | Out-Null
if (Test-Path vault) { Compress-Archive -Path vault -DestinationPath "$OutDir/vault-$ts.zip" -Force }
$commit = (git rev-parse HEAD).Trim()
$hasVault = Test-Path "$OutDir/vault-$ts.zip"
@{ timestamp = $ts; git_commit = $commit; database_dump = "horse-$ts.dump"; vault_archive = $hasVault;
   completeness = $(if ($hasVault) { "complete" } else { "incomplete_no_vault_archive" }) } |
  ConvertTo-Json | Set-Content "$OutDir/manifest-$ts.json"
Write-Output "backup written: $OutDir/horse-$ts.dump (commit $commit)"
