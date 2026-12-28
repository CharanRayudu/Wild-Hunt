# HORSE restore (Phase 4): restores a backup dump into a target database.
# Defaults to a separate horse_restore database so production data is never
# overwritten by a drill. Pass -TargetDb horse only for a real recovery.
param([Parameter(Mandatory=$true)][string]$DumpFile, [string]$TargetDb = "horse_restore")
$ErrorActionPreference = "Stop"
$cid = (docker compose ps -q postgres).Trim()
if (-not $cid) { throw "postgres container not running" }
docker exec $cid sh -c "dropdb -U horse --if-exists $TargetDb; createdb -U horse $TargetDb"
docker cp $DumpFile "${cid}:/tmp/restore.dump" | Out-Null
docker exec $cid sh -c "pg_restore -U horse -d $TargetDb /tmp/restore.dump"
$count = (docker exec $cid psql -U horse -d $TargetDb -t -A -c "SELECT COUNT(*) FROM engagements").Trim()
Write-Output "restore complete: $TargetDb engagements=$count"
